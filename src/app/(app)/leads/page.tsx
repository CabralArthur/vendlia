import Link from "next/link";
import { and, count, desc, eq, ilike, inArray, notInArray, type SQL } from "drizzle-orm";
import { requireSession } from "@/server/auth";
import { db, leads, businesses, LEAD_STAGES, type LeadStage } from "@/server/db";
import { Empty, Flag, PageHeader, StageBadge, STAGE_LABEL, cx, timeAgo } from "@/components/ui";
import { Search, Radar, Star, X } from "lucide-react";
import { Flash } from "@/components/flash";
import { segmentById } from "@/server/discovery/segments";
import { MARKETS, MARKET_IDS, type MarketId } from "@/lib/markets";

export const metadata = { title: "Leads" };

type SP = { q?: string; stage?: string; country?: string; page?: string; ok?: string; err?: string };

const PER_PAGE = 50;

function Rating({ rating, count: n }: { rating: number | null; count: number | null }) {
  if (!rating || !n) return <span className="subtle">Sem nota</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${n.toLocaleString("pt-BR")} avaliações no Google`}>
      <Star size={13} className="fill-[var(--warn)] text-[var(--warn)]" aria-hidden />
      <span className="num font-medium">{rating.toFixed(1).replace(".", ",")}</span>
      <span className="num text-[0.75rem] text-[var(--muted)]">({n.toLocaleString("pt-BR")})</span>
    </span>
  );
}

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.page ?? 1)) || 1);
  const q = sp.q?.trim() ?? "";
  const country = sp.country && (MARKET_IDS as string[]).includes(sp.country.toUpperCase()) ? (sp.country.toUpperCase() as MarketId) : null;

  // Filtros sem o país: servem também para contar os leads de cada país.
  const base: SQL[] = [eq(leads.orgId, s.orgId)];
  if (sp.stage === "discarded") base.push(inArray(leads.stage, ["lost", "do_not_contact"]));
  else if (sp.stage && (LEAD_STAGES as readonly string[]).includes(sp.stage)) base.push(eq(leads.stage, sp.stage as LeadStage));
  // Descartados (perdidos / não contatar) ficam fora da lista de trabalho, a não ser que sejam pedidos.
  else base.push(notInArray(leads.stage, ["lost", "do_not_contact"]));
  if (q) base.push(ilike(businesses.name, `%${q}%`));
  const where = country ? [...base, eq(businesses.country, country)] : base;

  const [rows, [total], byCountry] = await Promise.all([
    db
      .select({ lead: leads, b: businesses })
      .from(leads)
      .innerJoin(businesses, eq(businesses.id, leads.businessId))
      .where(and(...where))
      .orderBy(desc(leads.score), desc(leads.updatedAt))
      .limit(PER_PAGE)
      .offset((page - 1) * PER_PAGE),
    db.select({ n: count() }).from(leads).innerJoin(businesses, eq(businesses.id, leads.businessId)).where(and(...where)),
    db
      .select({ country: businesses.country, n: count() })
      .from(leads)
      .innerJoin(businesses, eq(businesses.id, leads.businessId))
      .where(and(...base))
      .groupBy(businesses.country),
  ]);
  const n = total?.n ?? 0;
  const counts = new Map(byCountry.map((r) => [r.country.toUpperCase(), r.n]));
  const allInFilter = byCountry.reduce((sum, r) => sum + r.n, 0);
  const countries = MARKET_IDS.filter((id) => (counts.get(id) ?? 0) > 0 || id === country);

  const qs = (patch: Partial<SP>) => {
    const p = new URLSearchParams(Object.entries({ q: sp.q, stage: sp.stage, country: country ?? undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    const str = p.toString();
    return str ? `/leads?${str}` : "/leads";
  };
  const filtered = !!(q || sp.stage || country);

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={`${n.toLocaleString("pt-BR")} ${n === 1 ? "empresa" : "empresas"}, das mais promissoras para as menos. Os agentes trazem e contatam os leads sozinhos.`}
      />
      <Flash sp={sp} />

      {countries.length > 0 && (
        <nav aria-label="Filtrar por país" className="no-scrollbar -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <Link
            href={qs({ country: undefined, page: undefined })}
            aria-current={!country ? "page" : undefined}
            className={cx("inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-[0.8125rem] font-medium ring-1 ring-inset transition-colors", !country ? "bg-[var(--brand-soft)] text-[var(--ink)] ring-[color-mix(in_oklab,var(--brand)_55%,var(--line))]" : "text-[var(--muted)] ring-[var(--line)] hover:text-[var(--ink)] hover:ring-[var(--line-strong)]")}
          >
            Todos os países <span className="num text-[0.75rem] text-[var(--muted)]">{allInFilter.toLocaleString("pt-BR")}</span>
          </Link>
          {countries.map((id) => {
            const on = country === id;
            return (
              <Link
                key={id}
                href={qs({ country: on ? undefined : id, page: undefined })}
                aria-current={on ? "page" : undefined}
                className={cx("inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-[0.8125rem] font-medium ring-1 ring-inset transition-colors", on ? "bg-[var(--brand-soft)] text-[var(--ink)] ring-[color-mix(in_oklab,var(--brand)_55%,var(--line))]" : "text-[var(--muted)] ring-[var(--line)] hover:text-[var(--ink)] hover:ring-[var(--line-strong)]")}
              >
                <Flag country={id} className="text-[1rem]" />
                {MARKETS[id].name}
                <span className="num text-[0.75rem] text-[var(--muted)]">{(counts.get(id) ?? 0).toLocaleString("pt-BR")}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <form method="get" role="search" className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto_auto]">
        {country && <input type="hidden" name="country" value={country} />}
        <div className="relative">
          <Search size={16} className="subtle pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" aria-hidden />
          <input className="field pl-9" name="q" placeholder="Buscar pelo nome da empresa" defaultValue={q} aria-label="Buscar pelo nome" />
        </div>
        <select className="field" name="stage" defaultValue={sp.stage ?? ""} aria-label="Etapa">
          <option value="">Em andamento</option>
          {LEAD_STAGES.filter((st) => st !== "lost" && st !== "do_not_contact").map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}
          <option value="discarded">Descartados</option>
        </select>
        <button className="btn btn-secondary">Filtrar</button>
        {filtered ? <Link href="/leads" className="btn btn-quiet"><X size={15} aria-hidden /> Limpar</Link> : <span className="hidden sm:block" />}
      </form>

      {rows.length === 0 ? (
        filtered ? (
          <Empty title="Nenhum lead com esses filtros" action={<Link href="/leads" className="btn btn-secondary">Limpar filtros</Link>}>
            Tente outra etapa, outro país ou um nome diferente.
          </Empty>
        ) : (
          <Empty title="Nenhum lead ainda" icon={<Radar size={18} />} action={<Link href="/agentes" className="btn btn-primary">Abrir agentes</Link>}>
            Com os agentes ligados, o Pesquisador traz para cá empresas que ainda não têm site.
          </Empty>
        )
      ) : (
        <div className="panel overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="table min-w-[860px]">
              <thead>
                <tr>
                  <th className="w-12"><span className="sr-only">País</span></th>
                  <th>Empresa</th>
                  <th>Segmento</th>
                  <th>Cidade</th>
                  <th>Nota Google</th>
                  <th>Etapa</th>
                  <th>Último contato</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ lead, b }) => (
                  <tr key={lead.id} className="relative">
                    <td className="text-[1.125rem]"><Flag country={b.country} /></td>
                    <td className="max-w-[300px]">
                      <Link href={`/leads/${lead.id}`} className="block truncate font-medium after:absolute after:inset-0 hover:text-[var(--brand-ink)]">{b.name}</Link>
                    </td>
                    <td className="muted max-w-[200px] truncate">{b.category ?? segmentById(b.segment).label}</td>
                    <td className="muted max-w-[180px] truncate">{b.city ?? "—"}</td>
                    <td><Rating rating={b.rating} count={b.ratingCount} /></td>
                    <td><StageBadge stage={lead.stage} /></td>
                    <td className="num whitespace-nowrap text-[0.8125rem] text-[var(--muted)]">{lead.lastContactAt ? timeAgo(lead.lastContactAt) : "Ainda não"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {n > PER_PAGE && (
        <nav aria-label="Paginação" className="mt-4 flex items-center justify-between text-sm">
          <span className="muted">Página <span className="num">{page}</span> de <span className="num">{Math.ceil(n / PER_PAGE)}</span></span>
          <div className="flex gap-2">
            {page > 1 && <Link className="btn btn-secondary btn-sm" href={qs({ page: String(page - 1) })}>Anterior</Link>}
            {page * PER_PAGE < n && <Link className="btn btn-secondary btn-sm" href={qs({ page: String(page + 1) })}>Próxima</Link>}
          </div>
        </nav>
      )}
    </>
  );
}
