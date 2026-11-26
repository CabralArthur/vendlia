import { db, organizations } from "@/server/db";
import { QUEUES, enqueue } from "@/server/queue";
import { localDayKey } from "@/server/whatsapp/limits";
import { agentSettings, type AgentId } from "@/lib/agents";
import { runFilter } from "./filter";
import { runOutreach } from "./outreach";
import { runResearcher } from "./researcher";
import type { AgentCtx, AgentOutcome } from "./runtime";

export const AGENT_TZ = "America/Recife";
export const AGENT_SCHEDULES = {
  researcher: "0 7 * * 1-6",
  filter: "30 8 * * 1-6",
  outreach: "15 9 * * 1-6",
} as const;

type ScheduledAgent = keyof typeof AGENT_SCHEDULES;

/** Filled in by each agent's module as it is implemented. */
export const AGENT_RUNNERS: Partial<Record<ScheduledAgent, (ctx: AgentCtx) => Promise<AgentOutcome>>> = {
  researcher: (ctx) => runResearcher(ctx),
  filter: (ctx) => runFilter(ctx),
  outreach: (ctx) => runOutreach(ctx),
};

export async function enqueueAgentRun(orgId: string, agent: AgentId, trigger: "schedule" | "manual", now = new Date()) {
  const jobId = trigger === "schedule" ? `agent-${agent}-${orgId}-${localDayKey(now)}` : `agent-${agent}-${orgId}-m${now.getTime()}`;
  await enqueue(QUEUES.agents, "run", { orgId, agent, trigger }, { jobId, attempts: 1 });
}

/** Queues today's run of `agent` for every org that has it switched on. */
export async function fanOut(agent: AgentId, now = new Date()): Promise<number> {
  const orgs = await db.select({ id: organizations.id, settings: organizations.settings }).from(organizations);
  let n = 0;
  for (const o of orgs) {
    const s = agentSettings(o.settings);
    if (!s.enabled || !s[agent].on) continue;
    await enqueueAgentRun(o.id, agent, "schedule", now);
    n++;
  }
  return n;
}
