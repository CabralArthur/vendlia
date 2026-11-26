"use server";
import { and, eq } from "drizzle-orm";
import { requireRole } from "@/server/auth";
import { act, str } from "@/server/action";
import { db, organizations, whatsappInstances } from "@/server/db";
import { getOrgSettings } from "@/server/org";
import { env } from "@/server/env";
import { EvolutionClient } from "@/server/whatsapp/evolution";
import { randomToken } from "@/lib/text";
import { normalizePhone } from "@/lib/phone";
import { audit } from "@/server/events";

/** Conexão do WhatsApp e número do operador; a tela fica em Agentes. */
const BACK = "/agentes";

function webhookUrl() {
  return `${env().APP_URL.replace(/\/$/, "")}/api/webhooks/evolution`;
}

export async function createInstanceAction(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act(BACK, async () => {
    const label = str(fd, "label") || "WhatsApp";
    const name = `vendlia-${s.org.slug.slice(0, 20)}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
    const token = randomToken(24);
    const client = EvolutionClient.fromEnv();
    const created = await client.createInstance(name, webhookUrl(), token);
    await db.insert(whatsappInstances).values({ orgId: s.orgId, name, label, webhookToken: token, status: "connecting", qrBase64: created.qrcode?.base64 ?? null });
    if (!created.qrcode?.base64) {
      const c = await client.connect(name).catch(() => null);
      if (c?.base64) await db.update(whatsappInstances).set({ qrBase64: c.base64 }).where(and(eq(whatsappInstances.orgId, s.orgId), eq(whatsappInstances.name, name)));
    }
    return "Número adicionado. Escaneie o QR code com o WhatsApp do número comercial.";
  });
}

async function ownInstance(orgId: string, id: string) {
  const [i] = await db.select().from(whatsappInstances).where(and(eq(whatsappInstances.id, id), eq(whatsappInstances.orgId, orgId)));
  if (!i) throw new Error("Número não encontrado.");
  return i;
}

/** op: qr (conectar / novo QR), refresh (status), pause (pausar/retomar), logout (desconectar), delete. */
export async function instanceAction(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act(BACK, async () => {
    const i = await ownInstance(s.orgId, str(fd, "instanceId"));
    const client = EvolutionClient.fromEnv();
    switch (str(fd, "op")) {
      case "qr": {
        await client.setWebhook(i.name, webhookUrl(), i.webhookToken).catch(() => {});
        const c = await client.connect(i.name);
        if (c.base64) {
          await db.update(whatsappInstances).set({ qrBase64: c.base64, status: "connecting" }).where(eq(whatsappInstances.id, i.id));
          return "Novo QR code gerado.";
        }
        const st = await client.connectionState(i.name);
        await db.update(whatsappInstances).set({ status: st.instance.state as "open" }).where(eq(whatsappInstances.id, i.id));
        return `Estado: ${st.instance.state}`;
      }
      case "refresh": {
        const st = await client.connectionState(i.name);
        await db.update(whatsappInstances).set({ status: st.instance.state as "open", ...(st.instance.state === "open" ? { qrBase64: null } : {}) }).where(eq(whatsappInstances.id, i.id));
        return `Estado: ${st.instance.state}`;
      }
      case "pause":
        await db.update(whatsappInstances).set({ paused: !i.paused }).where(eq(whatsappInstances.id, i.id));
        return i.paused ? "Envios retomados." : "Envios frios pausados neste número.";
      case "logout":
        await client.logout(i.name).catch(() => {});
        await db.update(whatsappInstances).set({ status: "close" }).where(eq(whatsappInstances.id, i.id));
        return "Número desconectado.";
      case "delete":
        await client.deleteInstance(i.name).catch(() => {});
        await db.delete(whatsappInstances).where(eq(whatsappInstances.id, i.id));
        return "Número removido.";
    }
    throw new Error("Operação inválida");
  });
}

/** Número que recebe os alertas de lead quente. Vazio remove. */
export async function saveOperatorWhatsapp(fd: FormData) {
  const s = await requireRole("owner", "admin");
  return act(BACK, async () => {
    const raw = str(fd, "operatorWhatsapp");
    const op = raw ? normalizePhone(raw, "BR") : null;
    if (raw && !op) throw new Error("Número inválido. Use DDD e número, ou +código do país.");
    const cur = await getOrgSettings(s.orgId);
    await db.update(organizations).set({ settings: { ...cur, operatorWhatsapp: op ?? undefined } }).where(eq(organizations.id, s.orgId));
    await audit(s.orgId, s.userId, "settings.operator_whatsapp");
    return op ? "Número para alertas salvo." : "Número para alertas removido.";
  });
}
