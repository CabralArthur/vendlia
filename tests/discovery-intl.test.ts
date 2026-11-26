import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, organizations, businesses, discoveryRuns } from "@/server/db";
import { defaultOrgSettings } from "@/server/org";
import { buildOverpassQuery, fetchGooglePlaces, fetchOsm, resolveCityArea, resolveNeighborhoodBox, type Candidate } from "@/server/discovery/connectors";
import { ingestCandidates } from "@/server/discovery/ingest";
import { startDiscoveryRun } from "@/server/discovery/start";
import { SEGMENTS } from "@/server/discovery/segments";
import { MARKETS } from "@/lib/markets";
import { resetEnvCache } from "@/server/env";
import { resetDb } from "./helpers";

const mx = { city: "Ciudad de México", country: "MX" as const, segment: "barbearia" as const };

describe("busca em qualquer país", () => {
  it("Nominatim usa o código do país e consulta cidade + país (sem estado) fora do Brasil", async () => {
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify([{ osm_type: "relation", osm_id: 1376330, addresstype: "city" }]));
    }) as unknown as typeof fetch;
    expect(await resolveCityArea(mx, f)).toBe(3_601_376_330);
    expect(urls[0]).toContain("countrycodes=mx");
    expect(urls[0]).not.toContain("state=");
    await resolveNeighborhoodBox({ ...mx, neighborhood: "Roma" }, f);
    expect(urls[1]).toContain("countrycodes=mx");
    expect(urls[1]).toContain("Mexico");
  });

  it("sem área resolvida, a busca por nome fica presa ao país", () => {
    const q = buildOverpassQuery(mx);
    expect(q).toContain('"ISO3166-1"="MX"');
    expect(q).toContain("(area.c)->.a");
    expect(buildOverpassQuery({ city: "Recife", state: "PE", segment: "barbearia" })).toContain('"admin_level"="8"');
  });

  it("candidatos do OSM carregam o país", async () => {
    const f = (async (url: string) =>
      new URL(url).host === "nominatim.openstreetmap.org"
        ? new Response("[]")
        : new Response(JSON.stringify({ elements: [{ type: "node", id: 5, tags: { name: "Barbería Roma", phone: "+52 55 1234 5678" } }] }))) as unknown as typeof fetch;
    const [c] = await fetchOsm(mx, f, { retryDelayMs: 0 });
    expect(c!.country).toBe("MX");
  });

  it("Google Places recebe regionCode, languageCode e termo no idioma do mercado", async () => {
    process.env.GOOGLE_PLACES_API_KEY = "k";
    resetEnvCache();
    const bodies: Record<string, unknown>[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ places: [{ id: "p1", displayName: { text: "Barbería Roma" } }] }));
    }) as unknown as typeof fetch;
    const r = await fetchGooglePlaces(mx, f);
    expect(bodies[0]).toMatchObject({ regionCode: "MX", languageCode: "es" });
    expect(String(bodies[0]!.textQuery)).toContain("barbería");
    expect(String(bodies[0]!.textQuery)).toContain("en Ciudad de México");
    expect(r[0]!.country).toBe("MX");
    await fetchGooglePlaces({ city: "Miami", country: "US", segment: "barbearia" }, f);
    expect(bodies[1]).toMatchObject({ regionCode: "US", languageCode: "en" });
    expect(String(bodies[1]!.textQuery)).toBe("barbershop in Miami");
    await fetchGooglePlaces({ city: "Recife", state: "PE", segment: "barbearia" }, f);
    expect(bodies[2]).toMatchObject({ regionCode: "BR", languageCode: "pt-BR", textQuery: "barbearia em Recife, PE" });
    delete process.env.GOOGLE_PLACES_API_KEY;
    resetEnvCache();
  });

  it("todo segmento tem o termo do Google nos 4 idiomas", () => {
    const langs = [...new Set(Object.values(MARKETS).map((m) => m.lang))];
    for (const s of SEGMENTS) for (const l of langs) expect(s.googleQuery[l]?.length).toBeGreaterThan(1);
  });
});

describe("ingest e execução internacionais", () => {
  let orgId: string;
  beforeAll(async () => {
    await resetDb();
    const [o] = await db.insert(organizations).values({ name: "Intl", slug: "intl", settings: defaultOrgSettings(), unlimited: true }).returning();
    orgId = o!.id;
  });

  it("candidato MX grava country e telefone com +52, sem DDD brasileiro", async () => {
    const c: Candidate = {
      source: "osm", externalId: "node/9", country: "MX", license: "x", payload: {},
      name: "Barbería Roma", segment: "barbearia", phone: "55 1234 5678", city: "Ciudad de México", state: "PE",
    };
    await ingestCandidates(orgId, [c]);
    const [b] = await db.select().from(businesses).where(eq(businesses.orgId, orgId));
    expect(b!.country).toBe("MX");
    expect(b!.phoneE164).toBe("525512345678");
  });

  it("startDiscoveryRun guarda o país nos params da busca", async () => {
    const { runId } = await startDiscoveryRun(orgId, { source: "osm", city: "Lisboa", country: "PT", segment: "salao", limit: 10 });
    const [r] = await db.select().from(discoveryRuns).where(eq(discoveryRuns.id, runId));
    expect((r!.params as { country?: string }).country).toBe("PT");
  });
});
