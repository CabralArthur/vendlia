import { db, discoveryRuns } from "@/server/db";
import { enqueue, QUEUES } from "@/server/queue";
import { env } from "@/server/env";
import type { MarketId } from "@/lib/markets";
import type { SegmentId } from "./segments";

export type DiscoveryParams = { source: "osm" | "google_places"; city: string; state?: string; country?: MarketId; segment: SegmentId; neighborhood?: string; limit: number };

/** Creates a discovery run and queues it. Throws on a missing Google key. */
export async function startDiscoveryRun(orgId: string, p: DiscoveryParams): Promise<{ runId: string }> {
  if (p.source === "google_places" && !env().GOOGLE_PLACES_API_KEY) throw new Error("Configure GOOGLE_PLACES_API_KEY para usar o Google Places.");
  const [run] = await db
    .insert(discoveryRuns)
    .values({
      orgId,
      source: p.source,
      params: { city: p.city, state: p.state, country: p.country ?? "BR", segment: p.segment, limit: p.limit, neighborhood: p.neighborhood },
      logs: [{ t: new Date().toISOString(), msg: "Na fila. A busca começa em instantes.", level: "info" }],
    })
    .returning();
  await enqueue(QUEUES.discovery, "run", { runId: run!.id }, { jobId: `disc-${run!.id}`, attempts: 2 });
  return { runId: run!.id };
}
