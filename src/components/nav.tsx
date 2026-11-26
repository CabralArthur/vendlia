"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Shield } from "lucide-react";
import { logoutAction } from "@/app/(auth)/actions";

const TABS = [
  { href: "/dashboard", label: "Visão geral" },
  { href: "/inbox", label: "Inbox", badgeKey: "inbox" },
  { href: "/agentes", label: "Agentes" },
  { href: "/leads", label: "Leads" },
] as const;

function isActive(path: string, href: string) {
  return path === href || path.startsWith(href + "/") || (href === "/leads" && path.startsWith("/studio"));
}

/** The four main tabs. Scrolls sideways on narrow screens. */
export function Nav({ badges }: { badges: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="no-scrollbar -mb-px flex h-full min-w-0 items-stretch overflow-x-auto">
      {TABS.map((t) => {
        const n = "badgeKey" in t ? badges[t.badgeKey] ?? 0 : 0;
        return (
          <Link key={t.href} href={t.href} className="tab" aria-current={isActive(path, t.href) ? "page" : undefined}>
            {t.label}
            {n > 0 && (
              <span className="num grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--brand)] px-1.5 text-[0.6875rem] font-medium text-[var(--ink)]" aria-label={`${n} aguardando você`}>
                {n > 99 ? "99+" : n}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Avatar button with the user's name, Administração (owner only) and Sair. */
export function UserMenu({ name, org, email, owner }: { name: string; org: string; email: string; owner: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const initials = name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "?";

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-9 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] pr-2.5 pl-1 text-[0.8125rem] text-[var(--ink)] transition-colors hover:border-[var(--line-strong)]"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--brand-soft)] text-[0.6875rem] font-semibold text-[var(--brand-ink)]">{initials}</span>
        <span className="hidden max-w-[10rem] truncate font-medium sm:inline">{name}</span>
        <ChevronDown size={14} className="text-[var(--muted)]" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="menu-pop">
          <div className="px-2.5 pt-2 pb-2.5">
            <div className="truncate text-[0.875rem] font-medium">{name}</div>
            <div className="muted truncate text-[0.75rem]">{email}</div>
            <div className="subtle truncate text-[0.75rem]">{org}</div>
          </div>
          <div className="my-1 h-px bg-[var(--line-strong)]" />
          {owner && (
            <Link href="/admin" role="menuitem" className="menu-item">
              <Shield size={15} aria-hidden /> Administração
            </Link>
          )}
          <form action={logoutAction}>
            <button role="menuitem" className="menu-item">
              <LogOut size={15} aria-hidden /> Sair
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
