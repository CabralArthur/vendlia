import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { agentActions, agentRuns, db } from "@/server/db";
import { redis } from "@/server/redis";
import { publish } from "@/server/realtime";
import { access, getOrg } from "@/server/billing";
import { getOrgSettings } from "@/server/org";
import { agentSettings, type AgentId, type AgentSettings } from "@/lib/agents";

export type AgentCtx = {
  orgId: string;
  runId: string;
  settings: AgentSettings;
  log(type: string, message: string, refs?: { leadId?: string; conversationId?: string; data?: unknown }): Promise<void>;
};
export type AgentOutcome = { summary: string; stats: Record<string, number> };
export type AgentRunResult =
  | { status: "done"; runId: string; outcome: AgentOutcome }
  | { status: "skipped"; reason: string }
  | { status: "failed"; runId: string; error: string };

const LOCK_SECONDS = 900;
// Deletes the lock only if it still holds our token: a run that outlived the TTL must not free another run's lock.
const RELEASE = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/** Runs one agent for one org: checks switches and billing, takes a Redis lock, and records the run and its actions. */
export async function runAgent(
  orgId: string,
  agent: AgentId,
  trigger: "schedule" | "event" | "manual",
  fn: (ctx: AgentCtx) => Promise<AgentOutcome>,
): Promise<AgentRunResult> {
  const settings = agentSettings(await getOrgSettings(orgId));
  if (!settings.enabled) return { status: "skipped", reason: "Agentes desligados" };
  if (!settings[agent].on) return { status: "skipped", reason: "Agente desligado" };
  const org = await getOrg(orgId);
  if (!org.unlimited) {
    const a = access(org);
    if (!a.ok) return { status: "skipped", reason: a.reason ?? "Plano sem acesso" };
  }

  const lockKey = `vendlia:agent:${orgId}:${agent}`;
  const token = randomUUID();
  const locked = await redis().set(lockKey, token, "EX", LOCK_SECONDS, "NX");
  if (locked !== "OK") return { status: "skipped", reason: "Já está rodando" };

  try {
    const [run] = await db.insert(agentRuns).values({ orgId, agent, trigger, status: "running" }).returning({ id: agentRuns.id });
    const runId = run!.id;
    await publish(orgId, { type: "agent", agent, status: "running" });
    const ctx: AgentCtx = {
      orgId,
      runId,
      settings,
      async log(type, message, refs) {
        await db.insert(agentActions).values({
          orgId,
          runId,
          agent,
          type,
          message,
          leadId: refs?.leadId ?? null,
          conversationId: refs?.conversationId ?? null,
          data: refs?.data ?? null,
        });
        await publish(orgId, { type: "agent", agent, status: "action" });
      },
    };
    try {
      const outcome = await fn(ctx);
      await db.update(agentRuns).set({ status: "done", summary: outcome.summary, stats: outcome.stats, finishedAt: new Date() }).where(eq(agentRuns.id, runId));
      await publish(orgId, { type: "agent", agent, status: "done" });
      return { status: "done", runId, outcome };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      await db.update(agentRuns).set({ status: "failed", error, finishedAt: new Date() }).where(eq(agentRuns.id, runId));
      await publish(orgId, { type: "agent", agent, status: "failed" });
      return { status: "failed", runId, error };
    }
  } finally {
    await redis().eval(RELEASE, 1, lockKey, token);
  }
}
