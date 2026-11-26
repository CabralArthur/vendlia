import type { Viewport } from "next";
import { Logo } from "@/components/ui";
import { appTheme } from "../fonts";

export const viewport: Viewport = { themeColor: "#09080d" };

const STEPS = [
  ["Os agentes acham as empresas", "Negócios bem avaliados que ainda não têm site, no Brasil e fora dele."],
  ["Cada uma ganha um site pronto", "Uma demonstração feita com as fotos e os dados reais da empresa."],
  ["Você entra para fechar", "O contato sai pelo WhatsApp e você é avisado quando alguém quer comprar."],
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={appTheme}>
      <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[var(--line)] bg-[var(--surface)] p-12 lg:flex xl:p-16">
          <div aria-hidden className="pointer-events-none absolute -top-40 -left-40 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--brand)_22%,transparent),transparent)]" />
          <Logo className="relative text-[1.25rem]" />
          <div className="relative max-w-md">
            <p className="font-display text-[2.5rem] leading-[1.08] font-medium tracking-[-0.035em] text-balance">Sua próxima venda começa antes do primeiro contato.</p>
            <ol className="mt-12 space-y-6">
              {STEPS.map(([t, d], i) => (
                <li key={t} className="flex gap-4">
                  <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full border border-[var(--line-strong)] text-[0.75rem] text-[var(--brand-ink)]">{i + 1}</span>
                  <div>
                    <div className="font-medium">{t}</div>
                    <div className="muted mt-0.5 text-[0.875rem]">{d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <p className="subtle relative text-[0.75rem]">© {new Date().getFullYear()} Vendlia</p>
        </div>
        <div className="flex items-center justify-center px-5 py-12">
          <div className="w-full max-w-[380px]">{children}</div>
        </div>
      </main>
    </div>
  );
}
