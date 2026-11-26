"use server";
import { eq } from "drizzle-orm";
import { requireSession, hashPassword } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, users } from "@/server/db";

/** Troca a senha de quem está logado; o card "Sua conta" fica em Agentes. */
export async function changePassword(fd: FormData) {
  const s = await requireSession();
  return act("/agentes", async () => {
    const pw = str(fd, "password");
    if (pw.length < 8) throw new Error("Senha muito curta.");
    await db.update(users).set({ passwordHash: await hashPassword(pw) }).where(eq(users.id, s.userId));
    return "Senha alterada.";
  });
}
