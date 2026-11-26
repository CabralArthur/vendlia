import type { Viewport } from "next";
import Link from "next/link";
import { and, eq, inArray, sql } from "drizzle-orm";
import { requireSession } from "@/server/auth";
import { db, conversations } from "@/server/db";
import { Nav, UserMenu } from "@/components/nav";
import { Live } from "@/components/live";
import { LiveDot, Logo } from "@/components/ui";
import { isOwnerEmail } from "@/server/owner";
import { appTheme } from "../fonts";

export const viewport: Viewport = { themeColor: "#09080d" };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const [inbox] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversations)
    .where(and(eq(conversations.orgId, s.orgId), inArray(conversations.state, ["HUMAN_REQUESTED", "HUMAN_ASSIGNED"])));

  return (
    <div className={appTheme}>
      <header className="topbar">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-8 px-4 sm:px-8">
          <Link href="/dashboard" className="flex h-14 items-center rounded-[var(--radius-sm)]" aria-label="Vendlia, visão geral">
            <Logo className="text-[1.0625rem]" />
          </Link>
          <div className="order-last -mx-4 h-11 w-[calc(100%+2rem)] border-t border-[var(--line)] px-1 sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-5 md:order-none md:mx-0 md:h-14 md:w-auto md:flex-1 md:border-0 md:px-0">
            <Nav badges={{ inbox: inbox?.n ?? 0 }} />
          </div>
          <div className="ml-auto flex h-14 items-center gap-4">
            <LiveDot />
            <UserMenu name={s.user.name} email={s.user.email} org={s.org.name} owner={isOwnerEmail(s.user.email)} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8 lg:py-10">{children}</main>
      <Live refreshOn={["agent", "message", "conversation", "lead", "instance"]} />
    </div>
  );
}
