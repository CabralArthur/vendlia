"use server";
import { eq, sql } from "drizzle-orm";
import { requireSession } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, organizations } from "@/server/db";
import { isOwnerEmail } from "@/server/owner";
import { audit } from "@/server/events";

async function requireOwner() {
  const s = await requireSession();
  if (!isOwnerEmail(s.user.email)) throw new Error("Acesso restrito à administração da plataforma");
  return s;
}

export async function adminAccountAction(fd: FormData) {
  const s = await requireOwner();
  return act("/admin", async () => {
    const orgId = str(fd, "orgId");
    const op = str(fd, "op");
    if (op !== "unlimited") throw new Error("Ação inválida");
    await db.update(organizations).set({ unlimited: sql`not ${organizations.unlimited}` }).where(eq(organizations.id, orgId));
    await audit(s.orgId, s.userId, `admin.${op}`, undefined, { orgId });
    return "Acesso total alterado.";
  });
}
