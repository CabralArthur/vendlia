import { z } from "zod";
import type { SiteContent } from "../db/schema";
import { segmentById, type SegmentId } from "../discovery/segments";
import { formatPhone, isLikelyMobile } from "@/lib/phone";
import { marketOf, type Lang } from "@/lib/markets";
import { LANG_NAME, segmentText, t } from "@/lib/i18n";
import { llmJson } from "./llm";

export type BusinessFacts = {
  name: string;
  segment: string;
  category?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  /** País (ISO-2) da empresa; define o idioma do site. Ausente = Brasil. */
  country?: string | null;
  phoneE164?: string | null;
  email?: string | null;
  instagram?: string | null;
  openingHours?: string | null;
  description?: string | null;
  services: string[];
  lat?: number | null;
  lng?: number | null;
};

type Copy0 = { noun: string; sub: (p: string) => string; about: (n: string, p: string) => string; cta: string; desc?: string[] };
type RuleCopy = Record<SegmentId, Copy0>;

const em = (p: string) => (p ? ` em ${p}` : "");
/** Plain, specific copy per segment. Never claims anything we don't know (years, quality, awards). */
const RULE_COPY_PT: RuleCopy = {
  barbearia: {
    noun: "Barbearia", cta: "Marcar horário",
    sub: (p) => `Corte, barba e acabamento${em(p)}. Escolha o dia e marque pelo WhatsApp.`,
    about: (n, p) => `${n} é uma barbearia${em(p)}. Mande uma mensagem pelo WhatsApp, escolha o serviço e o horário que fica melhor para você.`,
    desc: ["Corte na máquina, na tesoura ou dos dois jeitos.", "Barba feita e alinhada.", "Os dois no mesmo horário."],
  },
  salao: {
    noun: "Salão de beleza", cta: "Agendar horário",
    sub: (p) => `Cabelo e beleza${em(p)}. Agende seu horário pelo WhatsApp.`,
    about: (n, p) => `${n} é um salão de beleza${em(p)}. Tire suas dúvidas e agende pelo WhatsApp.`,
  },
  estetica: {
    noun: "Estética", cta: "Agendar avaliação",
    sub: (p) => `Tratamentos de estética${em(p)}. Tire suas dúvidas e agende pelo WhatsApp.`,
    about: (n, p) => `${n}: estética${em(p)}. Converse com a gente pelo WhatsApp para entender cada tratamento e marcar sua avaliação.`,
  },
  clinica: {
    noun: "Clínica", cta: "Agendar consulta",
    sub: (p) => `Atendimento${em(p)}. Agende sua consulta pelo WhatsApp.`,
    about: (n, p) => `${n}${em(p)}. Fale com a gente pelo WhatsApp para saber horários e agendar.`,
  },
  restaurante: {
    noun: "Restaurante", cta: "Fazer pedido",
    sub: (p) => `Restaurante${em(p)}. Veja o cardápio e faça seu pedido pelo WhatsApp.`,
    about: (n, p) => `${n} fica${em(p)}. Venha comer com a gente ou mande seu pedido pelo WhatsApp.`,
    desc: ["Pratos para o almoço do dia a dia.", "Peça pelo WhatsApp e receba onde estiver."],
  },
  cafeteria: {
    noun: "Cafeteria", cta: "Fazer pedido",
    sub: (p) => `Café e lanches${em(p)}. Peça pelo WhatsApp.`,
    about: (n, p) => `${n}${em(p)}. Passe para um café ou mande seu pedido pelo WhatsApp.`,
  },
  oficina: {
    noun: "Oficina mecânica", cta: "Pedir orçamento",
    sub: (p) => `Manutenção e reparo do seu carro${em(p)}. Peça seu orçamento pelo WhatsApp.`,
    about: (n, p) => `${n} é uma oficina mecânica${em(p)}. Mande o modelo do carro e o que está acontecendo pelo WhatsApp para receber um orçamento.`,
  },
  petshop: {
    noun: "Pet shop", cta: "Agendar",
    sub: (p) => `Cuidado para o seu pet${em(p)}. Agende pelo WhatsApp.`,
    about: (n, p) => `${n}${em(p)}. Fale com a gente pelo WhatsApp para agendar e tirar dúvidas.`,
  },
  servicos: {
    noun: "Serviços", cta: "Pedir orçamento",
    sub: (p) => `Atendimento${em(p)}. Conte o que você precisa e receba um orçamento pelo WhatsApp.`,
    about: (n, p) => `${n}${em(p)}. Mande uma mensagem pelo WhatsApp explicando o que você precisa.`,
  },
};

const emPT = (p: string) => (p ? ` em ${p}` : "");
/** pt-PT reaproveita o texto do pt-BR; só muda o que é claramente diferente em Portugal. */
const RULE_COPY_PT_PT: RuleCopy = {
  ...RULE_COPY_PT,
  barbearia: { ...RULE_COPY_PT.barbearia, cta: "Marcar hora", sub: (p) => `Corte, barba e acabamento${emPT(p)}. Escolha o dia e marque pelo WhatsApp.`, about: (n, p) => `${n} é uma barbearia${emPT(p)}. Envie uma mensagem pelo WhatsApp, escolha o serviço e a hora que lhe der mais jeito.` },
  salao: { ...RULE_COPY_PT.salao, noun: "Salão de cabeleireiro", cta: "Marcar hora", sub: (p) => `Cabelo e beleza${emPT(p)}. Marque a sua hora pelo WhatsApp.`, about: (n, p) => `${n} é um salão de cabeleireiro${emPT(p)}. Tire as suas dúvidas e marque pelo WhatsApp.` },
  estetica: { ...RULE_COPY_PT.estetica, cta: "Marcar avaliação", sub: (p) => `Tratamentos de estética${emPT(p)}. Tire as suas dúvidas e marque pelo WhatsApp.`, about: (n, p) => `${n}: estética${emPT(p)}. Fale connosco pelo WhatsApp para perceber cada tratamento e marcar a sua avaliação.` },
  clinica: { ...RULE_COPY_PT.clinica, cta: "Marcar consulta", sub: (p) => `Atendimento${emPT(p)}. Marque a sua consulta pelo WhatsApp.`, about: (n, p) => `${n}${emPT(p)}. Fale connosco pelo WhatsApp para saber os horários e marcar.` },
  restaurante: { ...RULE_COPY_PT.restaurante, cta: "Fazer reserva", sub: (p) => `Restaurante${emPT(p)}. Veja a ementa e faça o seu pedido pelo WhatsApp.`, about: (n, p) => `${n} fica${emPT(p)}. Venha comer connosco ou envie o seu pedido pelo WhatsApp.` },
  cafeteria: { ...RULE_COPY_PT.cafeteria, noun: "Café / Pastelaria", cta: "Fazer pedido", sub: (p) => `Café e lanches${emPT(p)}. Peça pelo WhatsApp.`, about: (n, p) => `${n}${emPT(p)}. Passe para um café ou envie o seu pedido pelo WhatsApp.` },
  oficina: { ...RULE_COPY_PT.oficina, noun: "Oficina auto", sub: (p) => `Manutenção e reparação do seu carro${emPT(p)}. Peça o seu orçamento pelo WhatsApp.`, about: (n, p) => `${n} é uma oficina auto${emPT(p)}. Envie o modelo do carro e o que se passa pelo WhatsApp para receber um orçamento.` },
  petshop: { ...RULE_COPY_PT.petshop, cta: "Marcar", sub: (p) => `Cuidados para o seu animal${emPT(p)}. Marque pelo WhatsApp.`, about: (n, p) => `${n}${emPT(p)}. Fale connosco pelo WhatsApp para marcar e tirar dúvidas.` },
  servicos: { ...RULE_COPY_PT.servicos, sub: (p) => `Atendimento${emPT(p)}. Diga-nos o que precisa e receba um orçamento pelo WhatsApp.`, about: (n, p) => `${n}${emPT(p)}. Envie uma mensagem pelo WhatsApp a explicar o que precisa.` },
};

const emES = (p: string) => (p ? ` en ${p}` : "");
const RULE_COPY_ES: RuleCopy = {
  barbearia: {
    noun: "Barbería", cta: "Reservar hora",
    sub: (p) => `Corte, barba y acabado${emES(p)}. Elige el día y reserva por WhatsApp.`,
    about: (n, p) => `${n} es una barbería${emES(p)}. Escríbenos por WhatsApp y elige el servicio y la hora que mejor te quede.`,
    desc: ["Corte a máquina, a tijera o de las dos formas.", "Barba hecha y alineada.", "Los dos en la misma hora."],
  },
  salao: {
    noun: "Salón de belleza", cta: "Reservar hora",
    sub: (p) => `Cabello y belleza${emES(p)}. Reserva tu hora por WhatsApp.`,
    about: (n, p) => `${n} es un salón de belleza${emES(p)}. Resuelve tus dudas y reserva por WhatsApp.`,
  },
  estetica: {
    noun: "Estética", cta: "Agendar evaluación",
    sub: (p) => `Tratamientos de estética${emES(p)}. Resuelve tus dudas y agenda por WhatsApp.`,
    about: (n, p) => `${n}: estética${emES(p)}. Escríbenos por WhatsApp para conocer cada tratamiento y agendar tu evaluación.`,
  },
  clinica: {
    noun: "Clínica", cta: "Agendar cita",
    sub: (p) => `Atención${emES(p)}. Agenda tu cita por WhatsApp.`,
    about: (n, p) => `${n}${emES(p)}. Escríbenos por WhatsApp para conocer los horarios y agendar.`,
  },
  restaurante: {
    noun: "Restaurante", cta: "Hacer pedido",
    sub: (p) => `Restaurante${emES(p)}. Mira la carta y haz tu pedido por WhatsApp.`,
    about: (n, p) => `${n} queda${emES(p)}. Ven a comer con nosotros o envía tu pedido por WhatsApp.`,
    desc: ["Platos para el almuerzo de todos los días.", "Pide por WhatsApp y recíbelo donde estés."],
  },
  cafeteria: {
    noun: "Cafetería", cta: "Hacer pedido",
    sub: (p) => `Café y meriendas${emES(p)}. Pide por WhatsApp.`,
    about: (n, p) => `${n}${emES(p)}. Pasa por un café o envía tu pedido por WhatsApp.`,
  },
  oficina: {
    noun: "Taller mecánico", cta: "Pedir cotización",
    sub: (p) => `Mantenimiento y reparación de tu auto${emES(p)}. Pide tu cotización por WhatsApp.`,
    about: (n, p) => `${n} es un taller mecánico${emES(p)}. Envía el modelo del auto y qué le pasa por WhatsApp para recibir una cotización.`,
  },
  petshop: {
    noun: "Tienda de mascotas", cta: "Agendar",
    sub: (p) => `Cuidado para tu mascota${emES(p)}. Agenda por WhatsApp.`,
    about: (n, p) => `${n}${emES(p)}. Escríbenos por WhatsApp para agendar y resolver dudas.`,
  },
  servicos: {
    noun: "Servicios", cta: "Pedir cotización",
    sub: (p) => `Atención${emES(p)}. Cuéntanos qué necesitas y recibe una cotización por WhatsApp.`,
    about: (n, p) => `${n}${emES(p)}. Envía un mensaje por WhatsApp explicando qué necesitas.`,
  },
};

const emEN = (p: string) => (p ? ` in ${p}` : "");
const RULE_COPY_EN: RuleCopy = {
  barbearia: {
    noun: "Barbershop", cta: "Book a time",
    sub: (p) => `Haircuts, beard trims and finishing${emEN(p)}. Pick a day and book on WhatsApp.`,
    about: (n, p) => `${n} is a barbershop${emEN(p)}. Message us on WhatsApp and pick the service and time that suit you best.`,
    desc: ["Clippers, scissors or both.", "A clean, shaped beard.", "Both in the same visit."],
  },
  salao: {
    noun: "Hair salon", cta: "Book a time",
    sub: (p) => `Hair and beauty${emEN(p)}. Book your time on WhatsApp.`,
    about: (n, p) => `${n} is a hair salon${emEN(p)}. Ask your questions and book on WhatsApp.`,
  },
  estetica: {
    noun: "Beauty salon", cta: "Book a consultation",
    sub: (p) => `Beauty treatments${emEN(p)}. Ask your questions and book on WhatsApp.`,
    about: (n, p) => `${n}: beauty treatments${emEN(p)}. Chat with us on WhatsApp to learn about each treatment and book your consultation.`,
  },
  clinica: {
    noun: "Clinic", cta: "Book an appointment",
    sub: (p) => `Patient care${emEN(p)}. Book your appointment on WhatsApp.`,
    about: (n, p) => `${n}${emEN(p)}. Message us on WhatsApp to ask about opening hours and to book.`,
  },
  restaurante: {
    noun: "Restaurant", cta: "Place an order",
    sub: (p) => `Restaurant${emEN(p)}. See the menu and place your order on WhatsApp.`,
    about: (n, p) => `${n} is located${emEN(p)}. Come eat with us or send your order on WhatsApp.`,
    desc: ["Everyday lunch dishes.", "Order on WhatsApp and get it wherever you are."],
  },
  cafeteria: {
    noun: "Coffee shop", cta: "Place an order",
    sub: (p) => `Coffee and snacks${emEN(p)}. Order on WhatsApp.`,
    about: (n, p) => `${n}${emEN(p)}. Stop by for a coffee or send your order on WhatsApp.`,
  },
  oficina: {
    noun: "Auto repair shop", cta: "Request a quote",
    sub: (p) => `Maintenance and repair for your car${emEN(p)}. Request a quote on WhatsApp.`,
    about: (n, p) => `${n} is an auto repair shop${emEN(p)}. Send your car's model and what is going on on WhatsApp to get a quote.`,
  },
  petshop: {
    noun: "Pet store", cta: "Book a visit",
    sub: (p) => `Care for your pet${emEN(p)}. Book on WhatsApp.`,
    about: (n, p) => `${n}${emEN(p)}. Message us on WhatsApp to book and ask questions.`,
  },
  servicos: {
    noun: "Services", cta: "Request a quote",
    sub: (p) => `Service${emEN(p)}. Tell us what you need and get a quote on WhatsApp.`,
    about: (n, p) => `${n}${emEN(p)}. Send a message on WhatsApp explaining what you need.`,
  },
};

const RULE_COPY: Record<Lang, RuleCopy> = { "pt-BR": RULE_COPY_PT, "pt-PT": RULE_COPY_PT_PT, es: RULE_COPY_ES, en: RULE_COPY_EN };

/** Idioma do site de uma empresa, pelo país dela (Brasil quando ausente). */
export const siteLang = (b: { country?: string | null }): Lang => marketOf(b.country).lang;

/** Deterministic content built ONLY from verified facts. Unverified items are listed in pendingReview. */
export function buildRuleContent(b: BusinessFacts): SiteContent {
  const lang = siteLang(b);
  const seg = segmentById(b.segment);
  const segTxt = segmentText(lang, seg.id);
  const place = [b.neighborhood, b.city].filter(Boolean).join(", ");
  const rc = RULE_COPY[lang][seg.id];
  const where = b.neighborhood ?? b.city ?? "";
  const heroTitle = where ? `${rc.noun} ${t(lang, "seoTitleIn")} ${where}` : rc.noun;
  const heroSubtitle = rc.sub(place);
  const ctaLabel = rc.cta;
  // O que o operador revisa fica sempre em pt-BR, qualquer que seja o idioma do site.
  const pendingReview: string[] = [];

  let services = b.services.map((s) => ({ name: s, description: "" }));
  if (services.length === 0) {
    services = segTxt.services.map((s, i) => ({ name: s, description: rc.desc?.[i] ?? "" }));
    pendingReview.push(`Serviços sugeridos para ${segmentText("pt-BR", seg.id).label.toLowerCase()} — confirmar com o cliente`);
  }

  const whatsapp = b.phoneE164 && isLikelyMobile(b.phoneE164) ? b.phoneE164 : undefined;
  const highlights: SiteContent["highlights"] = [];
  if (whatsapp) highlights.push({ title: t(lang, "autoHlWhatsapp"), description: t(lang, "autoHlWhatsappText") });
  if (place) highlights.push({ title: t(lang, "autoHlFind"), description: t(lang, "autoHlFindText", { place }) });
  if (b.openingHours) highlights.push({ title: t(lang, "autoHlHours"), description: b.openingHours });
  if (b.instagram) highlights.push({ title: t(lang, "autoHlInstagram"), description: `@${b.instagram}` });

  const faq: SiteContent["faq"] = [];
  if (b.address) faq.push({ question: t(lang, "autoFaqWhere"), answer: [b.address, place].filter(Boolean).join(" — ") });
  if (b.openingHours) faq.push({ question: t(lang, "autoFaqHours"), answer: b.openingHours });
  if (whatsapp) faq.push({ question: t(lang, "autoFaqContact"), answer: t(lang, "autoFaqContactAnswer", { phone: formatPhone(whatsapp) }) });

  if (!b.openingHours) pendingReview.push("Horário de funcionamento");
  if (!b.address) pendingReview.push("Endereço");
  if (!b.description) pendingReview.push("Texto de apresentação — confirmar com o cliente");

  const about = b.description ?? rc.about(b.name, place);

  return {
    lang,
    country: b.country ?? undefined,
    businessName: b.name,
    tagline: rc.noun,
    heroTitle,
    heroSubtitle,
    about,
    services,
    highlights,
    faq,
    ctaLabel,
    contact: {
      whatsapp,
      phone: b.phoneE164 ?? undefined,
      email: b.email ?? undefined,
      address: b.address ?? undefined,
      city: b.city ?? undefined,
      state: b.state ?? undefined,
      instagram: b.instagram ?? undefined,
      openingHours: b.openingHours ?? undefined,
      lat: b.lat ?? undefined,
      lng: b.lng ?? undefined,
    },
    seo: {
      title: `${b.name}${b.city ? ` | ${segTxt.label} ${t(lang, "seoTitleIn")} ${b.city}` : ""}`,
      description: t(lang, "seoDescription", {
        name: b.name,
        label: segTxt.label.toLowerCase(),
        where: place ? t(lang, "inPlace", { place }) : "",
      }).slice(0, 160),
    },
    pendingReview,
    generatedBy: "rules",
  };
}

const copySchema = z.object({
  tagline: z.string().min(2).max(60),
  heroTitle: z.string().min(3).max(90),
  heroSubtitle: z.string().min(10).max(200),
  ctaLabel: z.string().min(3).max(32),
  about: z.string().min(30).max(700),
  servicesTitle: z.string().min(3).max(60),
  servicesIntro: z.string().min(10).max(200),
  services: z.array(z.object({ name: z.string().min(2).max(60), description: z.string().max(160) })).max(8),
  highlightsTitle: z.string().min(3).max(60),
  highlights: z.array(z.object({ title: z.string().min(3).max(50), description: z.string().min(5).max(140) })).min(2).max(4),
  ctaTitle: z.string().min(3).max(80),
  ctaText: z.string().min(5).max(180),
  seoDescription: z.string().min(30).max(160),
});
type Copy = z.infer<typeof copySchema>;

/** Afirmações que não podemos provar, por idioma do texto. A lista pt-BR é a original. */
const BANNED: Record<Lang, RegExp> = {
  "pt-BR": /(anos de (experi|mercado|tradi)|desde (19|20)\d\d|melhor (da|de|do)|n[ºo°]\s*1\b|l[ií]der|premiad|certificad|garanti|avalia[çc]|estrelas|depoiment|clientes satisfeitos|milhares de|centenas de|r\$|\d+\s*%|promo[cç]|desconto|gr[aá]tis)/i,
  "pt-PT": /(anos de (experi|mercado|tradi)|desde (19|20)\d\d|melhor (da|de|do)|n[ºo°]\s*1\b|l[ií]der|premiad|certificad|garanti|avalia[çc]|estrelas|depoiment|clientes satisfeitos|milhares de|centenas de|r\$|\d+\s*%|promo[cç]|desconto|gr[aá]tis)/i,
  es: /(años de (experiencia|mercado|trayectoria)|desde (19|20)\d\d|el mejor|líder|premiad|certificad|garant[ií]a|reseñas|estrellas|testimonios|clientes satisfechos|miles de|cientos de|descuento|gratis|\d+\s*%|[$€£])/i,
  en: /(years of (experience|business|tradition)|since (19|20)\d\d|\bbest (in|of)\b|the best\b|#\s*1\b|\bleader\b|award|certified|guarantee|reviews|\bstars?\b|testimonial|satisfied customers|thousands of|hundreds of|discount|\bfree\b|\d+\s*%|[$€£])/i,
};

/** Remove o nome do negócio do texto, sem diferenciar maiúsculas. */
export function withoutName(text: string, name: string) {
  const n = name.trim();
  if (!n) return text;
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Nome curto ("Bar", "Ana") só sai como palavra inteira, para não apagar pedaços de outras palavras.
  return text.split(new RegExp(n.length < 4 ? `\\b${esc}\\b` : esc, "gi")).join(" ");
}

function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

/** Rejects copy that makes claims not grounded in the provided facts (awards, years, ratings, prices, numbers). */
export function copyIsGrounded(copy: object, facts: BusinessFacts) {
  // O nome do negócio é dado, não afirmação ("Star Barbearia", "Best Burger").
  const all = withoutName(strings(copy).join(" "), facts.name);
  if (BANNED[siteLang(facts)].test(all)) return false;
  const factText = JSON.stringify(facts);
  const numbers = all.match(/\d{2,}/g) ?? [];
  return numbers.every((n) => factText.includes(n));
}

const VOICE: Record<string, string> = {
  barber: "Barbearia: tom confiante, masculino sem clichês, direto e com atitude. Fale de estilo, acabamento e cuidado.",
  aesthetics: "Estética/clínica: tom acolhedor, elegante e calmo. Fale de cuidado, bem-estar e autoestima, sem promessas de resultado.",
  food: "Restaurante/café: tom caloroso e apetitoso, com vontade de comer. Fale de sabor, preparo e do jeito de pedir.",
  auto: "Oficina/serviço automotivo: tom objetivo, confiável e técnico na medida. Fale de diagnóstico, transparência e agilidade para pedir orçamento.",
  services: "Prestador de serviços: tom profissional, claro e próximo. Fale de praticidade e de como é fácil pedir um orçamento.",
};

export async function generateSiteContent(orgId: string, b: BusinessFacts, fetchImpl?: typeof fetch): Promise<SiteContent> {
  const base = buildRuleContent(b);
  const lang = base.lang ?? "pt-BR";
  const seg = segmentById(b.segment);
  const segLabel = segmentText(lang, seg.id).label;
  const serviceNames = base.services.map((x) => x.name).slice(0, 8);
  const llm = await llmJson(
    orgId,
    "site_copy",
    {
      system: [
        lang === "pt-BR"
          ? "Você é redator sênior de landing pages para pequenos negócios brasileiros. Escreva em português do Brasil, com frases curtas, específicas e que dão vontade de chamar no WhatsApp."
          : `Você é redator sênior de landing pages para pequenos negócios. Escreva TODO o texto do site em ${LANG_NAME[lang]}, no idioma dos clientes do negócio, com frases curtas, específicas e que dão vontade de chamar no WhatsApp.`,
        VOICE[seg.template] ?? VOICE.services,
        "Regras inegociáveis:",
        "- Use SOMENTE os fatos fornecidos. Não invente tempo de mercado, prêmios, certificações, avaliações, depoimentos, números, preços, promoções, descontos, garantias, horários, equipe, marcas ou serviços.",
        "- Em services, devolva exatamente os serviços da lista, na mesma ordem, cada um com uma descrição curta do que é o serviço (genérica, sem preço nem duração).",
        "- Destaques falam de como é ser atendido (ex.: agendar pelo WhatsApp, localização), nunca de conquistas.",
        "- Escreva como o dono do negócio falaria com um vizinho: simples, concreto, sem frase de efeito. Nada que soe como texto de IA ou de agência.",
        ...(lang === "pt-BR" ? [] : ["- As proibições abaixo valem também para os equivalentes no idioma do texto."]),
        "- Proibido: 'excelência', 'qualidade', 'experiência única', 'descubra', 'mais que um', 'do seu jeito', 'sem complicação', 'bateu a fome', 'no capricho', 'transforme', 'eleve', perguntas retóricas, exclamações, emojis, trios de adjetivos.",
        "- tagline: só a categoria, 1 a 3 palavras (ex.: 'Restaurante', 'Barbearia'). heroTitle: até 7 palavras, vira o título da seção Sobre, sem repetir o nome do negócio. heroSubtitle: 1 frase dizendo o que é, onde fica e como pedir. about: 2 frases no máximo.",
        'Responda SOMENTE com JSON válido: {"tagline","heroTitle","heroSubtitle","ctaLabel","about","servicesTitle","servicesIntro","services":[{"name","description"}],"highlightsTitle","highlights":[{"title","description"}],"ctaTitle","ctaText","seoDescription"}',
      ].join("\n"),
      user: `<fatos>\n${JSON.stringify({ nome: b.name, segmento: segLabel, categoria: b.category, bairro: b.neighborhood, cidade: b.city, uf: b.state, endereco: b.address, horario: b.openingHours, instagram: b.instagram, descricao: b.description, servicos: serviceNames, whatsapp: b.phoneE164 ? "sim" : "não" })}\n</fatos>`,
      schema: copySchema,
      maxTokens: 1400,
    },
    fetchImpl,
  );
  if (!llm || !copyIsGrounded(llm.data, b)) return base;
  const c: Copy = llm.data;
  // Keep the service list authoritative: only names we gave, in our order.
  const byName = new Map(c.services.map((x) => [x.name.trim().toLowerCase(), x.description.trim()]));
  const services = base.services.map((x) => ({ name: x.name, description: byName.get(x.name.toLowerCase()) ?? x.description }));
  return {
    ...base,
    tagline: c.tagline,
    heroTitle: c.heroTitle,
    heroSubtitle: c.heroSubtitle,
    ctaLabel: c.ctaLabel,
    about: c.about,
    services,
    highlights: c.highlights,
    sections: { servicesTitle: c.servicesTitle, servicesIntro: c.servicesIntro, highlightsTitle: c.highlightsTitle, ctaTitle: c.ctaTitle, ctaText: c.ctaText },
    seo: { ...base.seo, description: c.seoDescription },
    pendingReview: [...base.pendingReview, "Textos escritos pela IA: revise com o cliente"],
    generatedBy: "llm",
  };
}
