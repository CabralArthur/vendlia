import { clsx } from "clsx";
import type { ReactNode } from "react";
import type { LeadStage } from "@/server/db/schema";
import { STAGE_LABEL, INTENT_LABEL } from "@/lib/labels";
export { STAGE_LABEL, INTENT_LABEL };
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export const cx = clsx;

/* ───────────── Layout ───────────── */

export function Card({
  children,
  className,
  title,
  description,
  action,
  tour,
  flush,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  tour?: string;
  /** Remove body padding (tables, iframes). */
  flush?: boolean;
}) {
  return (
    <section className={cx("panel", className)} data-tour={tour}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[0.9375rem] font-medium leading-6">{title}</h2>
            {description && <p className="muted mt-0.5 text-[0.8125rem]">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

/** A titled group of content without the card frame. */
export function Section({ id, title, description, action, children, className }: { id?: string; title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cx("scroll-mt-24", className)}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.0625rem] font-medium leading-6">{title}</h2>
          {description && <p className="muted mt-0.5 text-[0.8125rem]">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-8">
      {back && <div className="mb-3 text-[0.8125rem]">{back}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.025em]">{title}</h1>
          {subtitle && <div className="muted mt-1.5 text-sm">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Big number with a small caption under it. */
export function Stat({ label, value, hint, emphasis }: { label: string; value: ReactNode; hint?: ReactNode; emphasis?: boolean }) {
  return (
    <div
      className={cx(
        "panel px-4 pt-4 pb-3.5",
        emphasis && "border-[color-mix(in_oklab,var(--brand)_45%,var(--line))] bg-[var(--brand-soft)] shadow-[var(--glow)]",
      )}
    >
      <div className="num text-[1.75rem] leading-none font-medium">{value}</div>
      <div className="muted mt-2 text-[0.75rem] font-medium">{label}</div>
      {hint && <div className="subtle mt-0.5 text-[0.75rem]">{hint}</div>}
    </div>
  );
}

/** Pulsing green dot with an optional caption ("ao vivo"). */
export function LiveDot({ label = "ao vivo", className }: { label?: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 text-[0.75rem] font-medium text-[var(--muted)]", className)}>
      <span className="live-dot" aria-hidden />
      {label}
    </span>
  );
}

const REGION_NAMES = new Intl.DisplayNames(["pt-BR"], { type: "region" });

/** Flag emoji for an ISO 3166-1 alpha-2 country code; renders nothing for an invalid code. */
export function Flag({ country, className }: { country: string | null | undefined; className?: string }) {
  const cc = (country ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  const emoji = String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0)));
  let name = cc;
  try {
    name = REGION_NAMES.of(cc) ?? cc;
  } catch {}
  return (
    <span role="img" aria-label={name} title={name} className={cx("leading-none", className)}>
      {emoji}
    </span>
  );
}

/* ───────────── Feedback ───────────── */

type Tone = "neutral" | "green" | "amber" | "red" | "blue" | "dark" | "signal";

const BADGE_TONES: Record<Tone, string> = {
  neutral: "bg-[var(--surface-2)] text-[var(--muted)] ring-[var(--line-strong)]",
  green: "bg-[var(--ok-bg)] text-[var(--live)] ring-[color-mix(in_oklab,var(--live)_32%,transparent)]",
  amber: "bg-[var(--warn-bg)] text-[var(--warn)] ring-[color-mix(in_oklab,var(--warn)_32%,transparent)]",
  red: "bg-[var(--danger-bg)] text-[var(--danger-ink)] ring-[color-mix(in_oklab,var(--danger)_38%,transparent)]",
  blue: "bg-[var(--brand-soft)] text-[var(--brand-ink)] ring-[color-mix(in_oklab,var(--brand)_40%,transparent)]",
  dark: "bg-[var(--surface-3)] text-[var(--ink)] ring-[var(--line-strong)]",
  signal: "bg-[var(--brand)] text-[var(--ink)] ring-[var(--brand)]",
};

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.75rem] font-medium leading-4 ring-1 ring-inset", BADGE_TONES[tone])}>
      {children}
    </span>
  );
}

export function Notice({ tone = "info", children, title }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode; title?: ReactNode }) {
  const map = {
    info: { cls: "bg-[var(--brand-soft)] border-[color-mix(in_oklab,var(--brand)_40%,var(--line))]", icon: "text-[var(--brand-ink)]", Icon: Info },
    warn: { cls: "bg-[var(--warn-bg)] border-[color-mix(in_oklab,var(--warn)_35%,var(--line))]", icon: "text-[var(--warn)]", Icon: AlertTriangle },
    error: { cls: "bg-[var(--danger-bg)] border-[color-mix(in_oklab,var(--danger)_40%,var(--line))]", icon: "text-[var(--danger-ink)]", Icon: XCircle },
    ok: { cls: "bg-[var(--ok-bg)] border-[color-mix(in_oklab,var(--live)_35%,var(--line))]", icon: "text-[var(--live)]", Icon: CheckCircle2 },
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex gap-2.5 rounded-[var(--radius)] border px-3.5 py-3 text-[0.8125rem] leading-5 text-[var(--ink)]", map.cls)}>
      <map.Icon size={16} className={cx("mt-0.5 shrink-0", map.icon)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        <div className={title ? "mt-0.5 text-[color-mix(in_oklab,var(--ink)_82%,transparent)]" : ""}>{children}</div>
      </div>
    </div>
  );
}

export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-dashed border-[var(--line-strong)] bg-[var(--surface)] px-6 py-14 text-center">
      {icon && <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--muted)] ring-1 ring-[var(--line)]">{icon}</div>}
      <div className="font-display text-[1rem] font-medium">{title}</div>
      {children && <div className="muted mt-1 max-w-sm text-sm">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ───────────── Forms ───────────── */

export function Field({
  label,
  children,
  hint,
  error,
  required,
  optional,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  optional?: boolean;
  className?: string;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="label">
        {label}
        {required && <span className="ml-0.5 text-[var(--danger)]" aria-hidden>*</span>}
        {optional && <span className="subtle ml-1 font-normal">(opcional)</span>}
      </span>
      {children}
      {error ? <span className="error-text block">{error}</span> : hint ? <span className="hint block">{hint}</span> : null}
    </label>
  );
}

export function Check({ name, label, description, defaultChecked, disabled }: { name: string; label: ReactNode; description?: ReactNode; defaultChecked?: boolean; disabled?: boolean }) {
  return (
    <label className={cx("flex items-start gap-2.5", disabled ? "opacity-60" : "cursor-pointer")}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="mt-0.5" />
      <span className="text-sm leading-5">
        <span className="font-medium">{label}</span>
        {description && <span className="muted mt-0.5 block text-[0.8125rem]">{description}</span>}
      </span>
    </label>
  );
}

/* ───────────── Domain labels (PT-BR) ───────────── */


export function StageBadge({ stage }: { stage: LeadStage }) {
  const tone: Tone =
    stage === "won" ? "green" : stage === "lost" || stage === "do_not_contact" ? "red" : ["interested", "negotiation", "proposal_sent"].includes(stage) ? "amber" : ["replied", "contacted", "ready_to_contact"].includes(stage) ? "blue" : "neutral";
  return <Badge tone={tone}>{STAGE_LABEL[stage]}</Badge>;
}


export const CONVERSATION_LABEL: Record<string, string> = {
  AI_ACTIVE: "Automático",
  HUMAN_REQUESTED: "Precisa de você",
  HUMAN_ASSIGNED: "Atribuída",
  HUMAN_ACTIVE: "Com você",
  RESOLVED: "Encerrada",
};

export const INSTANCE_LABEL: Record<string, [string, Tone]> = {
  open: ["Conectado", "green"],
  connecting: ["Aguardando QR code", "amber"],
  created: ["Aguardando QR code", "amber"],
  close: ["Desconectado", "red"],
  banned: ["Bloqueado", "red"],
};

export const SITE_STATUS_LABEL: Record<string, [string, Tone]> = {
  draft: ["Rascunho", "neutral"],
  preview: ["Prévia", "neutral"],
  approved: ["Aprovado", "blue"],
  published: ["No ar", "green"],
  unpublished: ["Fora do ar", "red"],
};

export const ROLE_LABEL: Record<string, string> = { owner: "Dono", admin: "Admin", operator: "Operador" };

export const PERMISSION_LABEL: Record<string, string> = {
  unknown: "Não verificado",
  public_business: "Telefone comercial público",
  opt_in: "Autorizou contato",
  opted_out: "Pediu para não ser contatado",
};

export function ScorePill({ score }: { score: number }) {
  const color = score >= 70 ? "var(--live)" : score >= 45 ? "var(--warn)" : "var(--muted)";
  return (
    <span className="inline-flex items-center gap-2" title={`Nota ${score} de 100`}>
      <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-[var(--surface-3)]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${score}%`, background: color }} />
      </span>
      <span className="num text-[0.8125rem] font-medium">{score}</span>
    </span>
  );
}

/** Mark + "Vendlia" wordmark. Size it with a text-* class (the mark follows the font size). */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5 font-display font-semibold tracking-[-0.03em] text-[var(--ink)]", className)}>
      <LogoMark className="h-[1.45em] w-[1.45em]" />
      <span>Vendlia</span>
    </span>
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 240" className={className} aria-hidden>
      <g transform="translate(8 14)">
        <path fill="#F7F6F9" d="M30 0H153Q183 0 183 30V59H46Q20 59 20 85V169H130L110 189H30Q0 189 0 159V30Q0 0 30 0Z" />
        <circle cx="30" cy="25" r="8" fill="#09080D" />
        <circle cx="55" cy="25" r="8" fill="#09080D" />
        <path fill="#A540F6" d="M92 195C120 176 147 141 170 98L183 66V138C191 152 204 160 225 165C203 170 190 184 183 208C174 186 160 174 139 169C155 158 167 145 173 124C153 156 125 181 92 195Z" />
      </g>
    </svg>
  );
}

export function timeAgo(d: Date | string | null | undefined) {
  if (!d) return "—";
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`;
  return new Date(d).toLocaleDateString("pt-BR");
}
