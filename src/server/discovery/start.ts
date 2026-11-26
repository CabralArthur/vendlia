import { db, discoveryRuns } from "@/server/db";
import { enqueue, QUEUES } from "@/server/queue";
import { assertQuota, consumeQuota } from "@/server/billing";
import { env } from "@/server/env";
import type { SegmentId } from "./segments";

export type DiscoveryParams = { source: "osm" | "google_places"; city: string; state: string; segment: SegmentId; neighborhood?: string; limit: number };

/** Creates a discovery run, charges the search quota and queues it. Throws on a missing Google key or exhausted quota. */
export async function startDiscoveryRun(orgId: string, p: DiscoveryParams): Promise<{ runId: string }> {
  if (p.source === "google_places" && !env().GOOGLE_PLACES_API_KEY) throw new Error("Configure GOOGLE_PLACES_API_KEY para usar o Google Places.");
  await assertQuota(orgId, "search");
  const [run] = await db
    .insert(discoveryRuns)
    .values({
      orgId,
      source: p.source,
      params: { city: p.city, state: p.state, segment: p.segment, limit: p.limit, neighborhood: p.neighborhood },
      logs: [{ t: new Date().toISOString(), msg: "Na fila. A busca começa em instantes.", level: "info" }],
    })
    .returning();
  await consumeQuota(orgId, "search");
  await enqueue(QUEUES.discovery, "run", { runId: run!.id }, { jobId: `disc-${run!.id}`, attempts: 2 });
  return { runId: run!.id };
}
