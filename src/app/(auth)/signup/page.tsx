import Link from "next/link";
import { signupAction } from "../actions";
import { Submit } from "@/components/submit";
import { Flash } from "@/components/flash";
import { Field, Logo } from "@/components/ui";
import { env } from "@/server/env";

export const metadata = { title: "Criar conta" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  if (!env().ALLOW_SIGNUP) {
    return (
      <>
        <Logo className="mb-10 text-[1.125rem] lg:hidden" />
        <h1 className="text-[1.75rem] font-semibold tracking-[-0.025em]">Cadastro indisponível</h1>
        <p className="muted mt-1.5 mb-7 text-sm">Novas contas não estão abertas.</p>
        <Link href="/login" className="btn btn-primary btn-block">Entrar</Link>
      </>
    );
  }
  return (
    <>
      <Logo className="mb-10 text-[1.125rem] lg:hidden" />
      <h1 className="text-[1.75rem] font-semibold tracking-[-0.025em]">Criar conta</h1>
      <p className="muted mt-1.5 mb-7 text-sm">Leva menos de um minuto.</p>
      <Flash sp={sp} />
      <form action={signupAction} className="space-y-4">
        <Field label="Seu nome"><input className="field" name="name" required autoComplete="name" /></Field>
        <Field label="Nome da sua empresa"><input className="field" name="orgName" required /></Field>
        <Field label="E-mail"><input className="field" name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Senha" hint="Mínimo de 8 caracteres"><input className="field" name="password" type="password" minLength={8} required autoComplete="new-password" /></Field>
        <label className="flex items-start gap-2.5 text-[0.8125rem] leading-5">
          <input type="checkbox" name="terms" required className="mt-0.5" />
          <span>Li e aceito os <Link href="/termos" target="_blank" className="font-semibold underline underline-offset-2">Termos de uso</Link> e a <Link href="/privacidade" target="_blank" className="font-semibold underline underline-offset-2">Política de privacidade</Link>.</span>
        </label>
        <Submit className="btn btn-primary btn-block" pendingText="Criando…">Criar conta</Submit>
      </form>
      <p className="muted mt-8 text-center text-sm">Já tem conta? <Link href="/login" className="font-semibold text-[var(--ink)] underline underline-offset-4">Entrar</Link></p>
    </>
  );
}
