import type { Lang } from "./markets";
import type { TemplateId } from "@/server/db/schema";
import type { SegmentId } from "@/server/discovery/segments";

/**
 * Tudo que o lead lê chega no idioma do mercado dele: rótulos fixos do site, mensagens de
 * abordagem, follow-up, resposta de espera e confirmação de opt-out. O painel do operador
 * continua em pt-BR e não passa por aqui.
 */

const SITE_PT_BR = {
  phone: "Telefone",
  whatsapp: "WhatsApp",
  address: "Endereço",
  hours: "Horário",
  instagram: "Instagram",
  email: "E-mail",
  howToGet: "Como chegar",
  contact: "Contato",
  visit: "Visite",
  talkToUs: "Fale com a gente",
  openMap: "Abrir no mapa",
  faqKicker: "Dúvidas",
  faqTitle: "Perguntas frequentes",
  demoTitle: "Prévia de demonstração",
  demoBanner: "Não é o site oficial do estabelecimento.",
  demoShort: "não é o site oficial",
  navLabel: "Seções",
  onInstagram: "no Instagram",
  photos: "Fotos",
  map: "Mapa",
  photo: "foto",
  fabLabel: "Falar no WhatsApp",
  sealFallback: "Desde sempre no bairro",
  waHello: "Olá! Vi o site de vocês e gostaria de mais informações.",
  waPrefix: "Olá! Vi o site de vocês.",
  waBook: "Quero agendar",
  waOrder: "Quero pedir",
  waQuote: "Quero um orçamento de",
  waOther: "Quero saber mais sobre",
  itemBook: "Agendar",
  itemOrder: "Pedir",
  itemQuote: "Orçar",
  itemOther: "Pedir orçamento",
  // Textos automáticos que só repetem o contato (o layout já os mostra); usados para filtrá-los.
  autoFaqWhere: "Onde fica?",
  autoFaqHours: "Qual o horário de atendimento?",
  autoFaqContact: "Como entro em contato?",
  autoFaqContactAnswer: "Pelo WhatsApp {{phone}}.",
  autoHlWhatsapp: "Atendimento pelo WhatsApp",
  autoHlWhatsappText: "Tire dúvidas e agende com um toque.",
  autoHlFind: "Fácil de encontrar",
  autoHlFindText: "Estamos em {{place}}.",
  autoHlHours: "Horário de funcionamento",
  autoHlInstagram: "Acompanhe no Instagram",
  seoDescription: "{{name}}: {{label}}{{where}}. Fale pelo WhatsApp.",
  inPlace: " em {{place}}",
  seoTitleIn: "em",
} as const;

export type SiteKey = keyof typeof SITE_PT_BR;
type SiteDict = Record<SiteKey, string>;

const MSG_PT_BR = {
  outreachTemplate:
    "Olá, {{saudacao}}! Aqui é {{operador}}. Vi a {{empresa}} aqui em {{cidade}} e montei uma demonstração de como poderia ficar um site para vocês: {{link}}\n\nÉ só uma prévia, sem compromisso. Se quiser, te explico como funciona. Caso prefira não receber mensagens, é só responder SAIR.",
  followUp:
    "Oi, {{saudacao}}! Conseguiu ver a demonstração do site da {{empresa}}? {{link}}\n\nSe não fizer sentido agora, sem problemas — é só responder SAIR que não envio mais nada.",
  optOutAck: "Tudo certo, não enviaremos mais mensagens. Obrigado e desculpe o incômodo!",
  recoveryFallback: "Oi! Passando para saber se ficou alguma dúvida sobre o site da {{empresa}}. Se preferir, é só responder SAIR.",
  holding: "Recebi sua mensagem! Já te respondo.",
  "holding.price_request": "Oi! Já vou te passar os valores certinhos.",
  "holding.purchase_intent": "Que ótimo! Já vou te chamar para acertarmos os detalhes.",
  "holding.negotiation": "Entendi! Já te respondo sobre isso.",
  "holding.demo_request": "Claro! Já te mostro.",
  "holding.initial_interest": "Que bom que gostou! Já te explico como funciona.",
  "holding.human_requested": "Claro! Já falo com você.",
  holdingNow: "Só um instante.",
  holdingNextDay: "Te respondo logo cedo, tudo bem?",
  holdingMonday: "Te respondo na segunda logo cedo, tudo bem?",
  fallbackOperator: "a equipe",
  fallbackCity: "sua cidade",
  "greeting.morning": "bom dia",
  "greeting.afternoon": "boa tarde",
  "greeting.evening": "boa noite",
} as const;

export type MsgKey = keyof typeof MSG_PT_BR;
type MsgDict = Record<MsgKey, string>;

const SITE_PT_PT: SiteDict = {
  ...SITE_PT_BR,
  contact: "Contacto",
  talkToUs: "Fale connosco",
  phone: "Telemóvel",
  waHello: "Olá! Vi o site de vocês e gostaria de mais informações.",
  waBook: "Quero marcar",
  itemBook: "Marcar",
  autoFaqContact: "Como entro em contacto?",
  autoHlFind: "Fácil de encontrar",
  seoDescription: "{{name}}: {{label}}{{where}}. Fale pelo WhatsApp.",
};

const SITE_ES: SiteDict = {
  phone: "Teléfono",
  whatsapp: "WhatsApp",
  address: "Dirección",
  hours: "Horario",
  instagram: "Instagram",
  email: "Correo",
  howToGet: "Cómo llegar",
  contact: "Contacto",
  visit: "Visítanos",
  talkToUs: "Escríbenos",
  openMap: "Abrir en el mapa",
  faqKicker: "Dudas",
  faqTitle: "Preguntas frecuentes",
  demoTitle: "Vista previa de demostración",
  demoBanner: "No es el sitio oficial del establecimiento.",
  demoShort: "no es el sitio oficial",
  navLabel: "Secciones",
  onInstagram: "en Instagram",
  photos: "Fotos",
  map: "Mapa",
  photo: "foto",
  fabLabel: "Escribir por WhatsApp",
  sealFallback: "Desde siempre en el barrio",
  waHello: "¡Hola! Vi su sitio web y me gustaría tener más información.",
  waPrefix: "¡Hola! Vi su sitio web.",
  waBook: "Quiero reservar",
  waOrder: "Quiero pedir",
  waQuote: "Quiero una cotización de",
  waOther: "Quiero saber más sobre",
  itemBook: "Reservar",
  itemOrder: "Pedir",
  itemQuote: "Cotizar",
  itemOther: "Pedir cotización",
  autoFaqWhere: "¿Dónde queda?",
  autoFaqHours: "¿Cuál es el horario de atención?",
  autoFaqContact: "¿Cómo los contacto?",
  autoFaqContactAnswer: "Por WhatsApp {{phone}}.",
  autoHlWhatsapp: "Atención por WhatsApp",
  autoHlWhatsappText: "Resuelve dudas y reserva con un toque.",
  autoHlFind: "Fácil de encontrar",
  autoHlFindText: "Estamos en {{place}}.",
  autoHlHours: "Horario de atención",
  autoHlInstagram: "Síguenos en Instagram",
  seoDescription: "{{name}}: {{label}}{{where}}. Escribe por WhatsApp.",
  inPlace: " en {{place}}",
  seoTitleIn: "en",
};

const SITE_EN: SiteDict = {
  phone: "Phone",
  whatsapp: "WhatsApp",
  address: "Address",
  hours: "Hours",
  instagram: "Instagram",
  email: "Email",
  howToGet: "Directions",
  contact: "Contact",
  visit: "Visit",
  talkToUs: "Get in touch",
  openMap: "Open in maps",
  faqKicker: "Questions",
  faqTitle: "Frequently asked questions",
  demoTitle: "Demo preview",
  demoBanner: "This is not the business's official website.",
  demoShort: "not the official site",
  navLabel: "Sections",
  onInstagram: "on Instagram",
  photos: "Photos",
  map: "Map",
  photo: "photo",
  fabLabel: "Chat on WhatsApp",
  sealFallback: "Always in the neighborhood",
  waHello: "Hi! I saw your website and would like more information.",
  waPrefix: "Hi! I saw your website.",
  waBook: "I'd like to book",
  waOrder: "I'd like to order",
  waQuote: "I'd like a quote for",
  waOther: "I'd like to know more about",
  itemBook: "Book",
  itemOrder: "Order",
  itemQuote: "Get a quote",
  itemOther: "Request a quote",
  autoFaqWhere: "Where are you located?",
  autoFaqHours: "What are your opening hours?",
  autoFaqContact: "How do I get in touch?",
  autoFaqContactAnswer: "On WhatsApp at {{phone}}.",
  autoHlWhatsapp: "Service on WhatsApp",
  autoHlWhatsappText: "Ask questions and book with one tap.",
  autoHlFind: "Easy to find",
  autoHlFindText: "We are in {{place}}.",
  autoHlHours: "Opening hours",
  autoHlInstagram: "Follow us on Instagram",
  seoDescription: "{{name}}: {{label}}{{where}}. Message us on WhatsApp.",
  inPlace: " in {{place}}",
  seoTitleIn: "in",
};

const MSG_PT_PT: MsgDict = {
  ...MSG_PT_BR,
  outreachTemplate:
    "Olá, {{saudacao}}! Fala {{operador}}. Vi a {{empresa}} em {{cidade}} e preparei uma demonstração de como poderia ficar um site para vós: {{link}}\n\nÉ só uma pré-visualização, sem compromisso. Se quiser, explico como funciona. Se preferir não receber mensagens, basta responder SAIR.",
  followUp:
    "Olá, {{saudacao}}! Conseguiu ver a demonstração do site da {{empresa}}? {{link}}\n\nSe não fizer sentido agora, sem problema — basta responder SAIR que não envio mais nada.",
  optOutAck: "Tudo certo, não enviaremos mais mensagens. Obrigado e desculpe o incómodo!",
  recoveryFallback: "Olá! Passo para saber se ficou alguma dúvida sobre o site da {{empresa}}. Se preferir, basta responder SAIR.",
  holding: "Recebi a sua mensagem! Já respondo.",
  "holding.price_request": "Olá! Já lhe passo os valores certinhos.",
  "holding.purchase_intent": "Que ótimo! Já falo consigo para acertarmos os detalhes.",
  "holding.negotiation": "Entendi! Já respondo sobre isso.",
  "holding.demo_request": "Claro! Já lhe mostro.",
  "holding.initial_interest": "Ainda bem que gostou! Já explico como funciona.",
  "holding.human_requested": "Claro! Já falo consigo.",
  holdingNextDay: "Respondo logo de manhã, está bem?",
  holdingMonday: "Respondo na segunda-feira logo de manhã, está bem?",
  fallbackOperator: "a equipa",
  fallbackCity: "a sua cidade",
};

const MSG_ES: MsgDict = {
  outreachTemplate:
    "Hola, {{saudacao}}! Soy {{operador}}. Vi {{empresa}} aquí en {{cidade}} y preparé una demostración de cómo podría verse un sitio web para ustedes: {{link}}\n\nEs solo una vista previa, sin compromiso. Si quieres, te explico cómo funciona. Si prefieres no recibir mensajes, responde BAJA.",
  followUp:
    "Hola, {{saudacao}}! ¿Pudiste ver la demostración del sitio de {{empresa}}? {{link}}\n\nSi ahora no te interesa, no hay problema: responde BAJA y no te escribo más.",
  optOutAck: "Listo, no enviaremos más mensajes. ¡Gracias y disculpa la molestia!",
  recoveryFallback: "¡Hola! Paso para saber si quedó alguna duda sobre el sitio de {{empresa}}. Si prefieres, responde BAJA.",
  holding: "¡Recibí tu mensaje! Ya te respondo.",
  "holding.price_request": "¡Hola! Ya te paso los valores exactos.",
  "holding.purchase_intent": "¡Qué bueno! Ya te escribo para acordar los detalles.",
  "holding.negotiation": "¡Entendido! Ya te respondo sobre eso.",
  "holding.demo_request": "¡Claro! Ya te lo muestro.",
  "holding.initial_interest": "¡Qué bueno que te gustó! Ya te explico cómo funciona.",
  "holding.human_requested": "¡Claro! Ya hablo contigo.",
  holdingNow: "Un momento.",
  holdingNextDay: "Te respondo a primera hora, ¿te parece bien?",
  holdingMonday: "Te respondo el lunes a primera hora, ¿te parece bien?",
  fallbackOperator: "el equipo",
  fallbackCity: "tu ciudad",
  "greeting.morning": "buenos días",
  "greeting.afternoon": "buenas tardes",
  "greeting.evening": "buenas noches",
};

const MSG_EN: MsgDict = {
  outreachTemplate:
    "Hi, {{saudacao}}! This is {{operador}}. I came across {{empresa}} in {{cidade}} and put together a demo of what a website could look like for you: {{link}}\n\nIt's just a preview, no strings attached. If you like, I can explain how it works. If you'd rather not receive messages, just reply STOP.",
  followUp:
    "Hi, {{saudacao}}! Did you get a chance to see the website demo for {{empresa}}? {{link}}\n\nIf it doesn't make sense right now, no problem: just reply STOP and I won't write again.",
  optOutAck: "Done, we won't send any more messages. Thank you, and sorry for the interruption!",
  recoveryFallback: "Hi! Just checking whether you had any questions about the website for {{empresa}}. If you prefer, just reply STOP.",
  holding: "Got your message! I'll get back to you shortly.",
  "holding.price_request": "Hi! I'll send you the exact pricing shortly.",
  "holding.purchase_intent": "Great! I'll message you shortly to sort out the details.",
  "holding.negotiation": "Understood! I'll get back to you on that shortly.",
  "holding.demo_request": "Of course! I'll show you shortly.",
  "holding.initial_interest": "Glad you liked it! I'll explain how it works shortly.",
  "holding.human_requested": "Of course! I'll reach out to you shortly.",
  holdingNow: "Just a moment.",
  holdingNextDay: "I'll reply first thing in the morning, okay?",
  holdingMonday: "I'll reply first thing Monday morning, okay?",
  fallbackOperator: "the team",
  fallbackCity: "your city",
  "greeting.morning": "good morning",
  "greeting.afternoon": "good afternoon",
  "greeting.evening": "good evening",
};

const SITE: Record<Lang, SiteDict> = { "pt-BR": SITE_PT_BR, "pt-PT": SITE_PT_PT, es: SITE_ES, en: SITE_EN };
const MSG: Record<Lang, MsgDict> = { "pt-BR": MSG_PT_BR, "pt-PT": MSG_PT_PT, es: MSG_ES, en: MSG_EN };

/** Texto no idioma; `vars` troca `{{nome}}` (variável ausente fica como está). */
export function t(lang: Lang, key: SiteKey | MsgKey, vars?: Record<string, string>): string {
  const text = (key in SITE_PT_BR ? SITE[lang]?.[key as SiteKey] : MSG[lang]?.[key as MsgKey]) ?? (SITE_PT_BR as Record<string, string>)[key] ?? (MSG_PT_BR as Record<string, string>)[key] ?? key;
  return vars ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => vars[k] ?? m) : text;
}

/** Todas as variantes de um texto fixo, para filtrar o que o layout já mostra. */
export function allLangs(key: SiteKey): Set<string> {
  return new Set((Object.keys(SITE) as Lang[]).map((l) => SITE[l][key]));
}

/** Saudação pela hora local do lead: <12 manhã, <18 tarde, senão noite. */
export function greetingFor(lang: Lang, hour: number): string {
  return t(lang, hour < 12 ? "greeting.morning" : hour < 18 ? "greeting.afternoon" : "greeting.evening");
}

/** Nome do idioma, em pt-BR, para instruir a IA ("escreva em ..."). */
export const LANG_NAME: Record<Lang, string> = {
  "pt-BR": "português do Brasil",
  "pt-PT": "português de Portugal",
  es: "espanhol (neutro, de América Latina)",
  en: "inglês americano",
};

/* ------------------------- Temas do site: textos padrão ------------------------ */

type ThemeText = { servicesTitle: string; servicesIntro: string; highlightsTitle: string; ctaTitle: string; ctaText: string; aboutTitle: string };

const THEME_PT_BR: Record<TemplateId, ThemeText> = {
  barber: { servicesTitle: "Serviços", servicesIntro: "Escolha o serviço e marque seu horário pelo WhatsApp.", highlightsTitle: "A casa", ctaTitle: "Marque seu horário", ctaText: "Mande uma mensagem e escolha o melhor dia.", aboutTitle: "A casa" },
  aesthetics: { servicesTitle: "Tratamentos", servicesIntro: "Tire suas dúvidas e agende pelo WhatsApp.", highlightsTitle: "Como atendemos", ctaTitle: "Agende sua avaliação", ctaText: "Converse com a gente pelo WhatsApp e escolha seu horário.", aboutTitle: "Sobre" },
  food: { servicesTitle: "Cardápio", servicesIntro: "Peça pelo WhatsApp.", highlightsTitle: "Da casa", ctaTitle: "Faça seu pedido", ctaText: "Mande uma mensagem pelo WhatsApp.", aboutTitle: "A casa" },
  auto: { servicesTitle: "Serviços", servicesIntro: "Conte o que está acontecendo com o carro e peça seu orçamento pelo WhatsApp.", highlightsTitle: "Como trabalhamos", ctaTitle: "Peça seu orçamento", ctaText: "Mande o modelo do carro e o que está acontecendo.", aboutTitle: "A oficina" },
  services: { servicesTitle: "Serviços", servicesIntro: "Diga o que você precisa e receba um orçamento pelo WhatsApp.", highlightsTitle: "Como atendemos", ctaTitle: "Fale com a gente", ctaText: "Mande uma mensagem contando o que você precisa.", aboutTitle: "Sobre" },
};

const THEME_ES: Record<TemplateId, ThemeText> = {
  barber: { servicesTitle: "Servicios", servicesIntro: "Elige el servicio y reserva tu hora por WhatsApp.", highlightsTitle: "El local", ctaTitle: "Reserva tu hora", ctaText: "Escríbenos y elige el mejor día.", aboutTitle: "El local" },
  aesthetics: { servicesTitle: "Tratamientos", servicesIntro: "Resuelve tus dudas y agenda por WhatsApp.", highlightsTitle: "Cómo atendemos", ctaTitle: "Agenda tu evaluación", ctaText: "Escríbenos por WhatsApp y elige tu horario.", aboutTitle: "Sobre nosotros" },
  food: { servicesTitle: "Carta", servicesIntro: "Pide por WhatsApp.", highlightsTitle: "De la casa", ctaTitle: "Haz tu pedido", ctaText: "Escríbenos por WhatsApp.", aboutTitle: "La casa" },
  auto: { servicesTitle: "Servicios", servicesIntro: "Cuéntanos qué le pasa al auto y pide tu cotización por WhatsApp.", highlightsTitle: "Cómo trabajamos", ctaTitle: "Pide tu cotización", ctaText: "Envía el modelo del auto y qué le está pasando.", aboutTitle: "El taller" },
  services: { servicesTitle: "Servicios", servicesIntro: "Dinos qué necesitas y recibe una cotización por WhatsApp.", highlightsTitle: "Cómo atendemos", ctaTitle: "Escríbenos", ctaText: "Envía un mensaje contándonos qué necesitas.", aboutTitle: "Sobre nosotros" },
};

const THEME_EN: Record<TemplateId, ThemeText> = {
  barber: { servicesTitle: "Services", servicesIntro: "Pick a service and book your time on WhatsApp.", highlightsTitle: "The shop", ctaTitle: "Book your time", ctaText: "Send a message and pick the best day.", aboutTitle: "The shop" },
  aesthetics: { servicesTitle: "Treatments", servicesIntro: "Ask your questions and book on WhatsApp.", highlightsTitle: "How we work", ctaTitle: "Book your consultation", ctaText: "Chat with us on WhatsApp and pick your time.", aboutTitle: "About" },
  food: { servicesTitle: "Menu", servicesIntro: "Order on WhatsApp.", highlightsTitle: "House favorites", ctaTitle: "Place your order", ctaText: "Send us a message on WhatsApp.", aboutTitle: "The place" },
  auto: { servicesTitle: "Services", servicesIntro: "Tell us what is going on with your car and get a quote on WhatsApp.", highlightsTitle: "How we work", ctaTitle: "Get a quote", ctaText: "Send your car's model and what is happening.", aboutTitle: "The shop" },
  services: { servicesTitle: "Services", servicesIntro: "Tell us what you need and get a quote on WhatsApp.", highlightsTitle: "How we work", ctaTitle: "Get in touch", ctaText: "Send a message telling us what you need.", aboutTitle: "About" },
};

const THEME_PT_PT: Record<TemplateId, ThemeText> = {
  ...THEME_PT_BR,
  barber: { ...THEME_PT_BR.barber, servicesIntro: "Escolha o serviço e marque a sua hora pelo WhatsApp.", ctaTitle: "Marque a sua hora" },
  aesthetics: { ...THEME_PT_BR.aesthetics, servicesIntro: "Tire as suas dúvidas e marque pelo WhatsApp.", ctaTitle: "Marque a sua avaliação", ctaText: "Fale connosco pelo WhatsApp e escolha o seu horário." },
  food: { ...THEME_PT_BR.food, ctaTitle: "Faça o seu pedido" },
  auto: { ...THEME_PT_BR.auto, servicesIntro: "Conte-nos o que se passa com o carro e peça o seu orçamento pelo WhatsApp.", ctaTitle: "Peça o seu orçamento", ctaText: "Envie o modelo do carro e o que se passa." },
  services: { ...THEME_PT_BR.services, servicesIntro: "Diga-nos o que precisa e receba um orçamento pelo WhatsApp.", ctaTitle: "Fale connosco", ctaText: "Envie uma mensagem a contar o que precisa." },
};

const THEME: Record<Lang, Record<TemplateId, ThemeText>> = { "pt-BR": THEME_PT_BR, "pt-PT": THEME_PT_PT, es: THEME_ES, en: THEME_EN };

/** Textos padrão das seções de um tema, no idioma. */
export function themeText(lang: Lang, template: TemplateId): ThemeText {
  return (THEME[lang] ?? THEME_PT_BR)[template] ?? THEME_PT_BR.services;
}

/* ----------------------- Segmentos: rótulo e serviços sugeridos ---------------------- */

type SegText = { label: string; services: string[] };

const SEG_PT_BR: Record<SegmentId, SegText> = {
  barbearia: { label: "Barbearia", services: ["Corte de cabelo", "Barba", "Corte + barba"] },
  salao: { label: "Salão de beleza", services: ["Corte", "Escova", "Coloração"] },
  estetica: { label: "Estética", services: ["Limpeza de pele", "Design de sobrancelhas", "Depilação"] },
  clinica: { label: "Clínica / Saúde", services: ["Consultas", "Avaliação"] },
  restaurante: { label: "Restaurante", services: ["Almoço", "Delivery"] },
  cafeteria: { label: "Cafeteria / Padaria", services: ["Cafés", "Lanches"] },
  oficina: { label: "Oficina mecânica", services: ["Revisão", "Troca de óleo", "Freios e suspensão"] },
  petshop: { label: "Pet shop / Veterinária", services: ["Banho e tosa", "Consulta veterinária"] },
  servicos: { label: "Serviços gerais", services: ["Orçamento sem compromisso"] },
};

const SEG_PT_PT: Record<SegmentId, SegText> = {
  ...SEG_PT_BR,
  salao: { label: "Salão de cabeleireiro", services: ["Corte", "Brushing", "Coloração"] },
  estetica: { label: "Estética", services: ["Limpeza de pele", "Design de sobrancelhas", "Depilação"] },
  cafeteria: { label: "Café / Pastelaria", services: ["Cafés", "Lanches"] },
  oficina: { label: "Oficina auto", services: ["Revisão", "Mudança de óleo", "Travões e suspensão"] },
  petshop: { label: "Loja de animais / Veterinário", services: ["Banho e tosquia", "Consulta veterinária"] },
  servicos: { label: "Serviços gerais", services: ["Orçamento sem compromisso"] },
};

const SEG_ES: Record<SegmentId, SegText> = {
  barbearia: { label: "Barbería", services: ["Corte de pelo", "Barba", "Corte + barba"] },
  salao: { label: "Salón de belleza", services: ["Corte", "Peinado", "Coloración"] },
  estetica: { label: "Estética", services: ["Limpieza facial", "Diseño de cejas", "Depilación"] },
  clinica: { label: "Clínica / Salud", services: ["Consultas", "Evaluación"] },
  restaurante: { label: "Restaurante", services: ["Almuerzo", "Delivery"] },
  cafeteria: { label: "Cafetería / Panadería", services: ["Cafés", "Meriendas"] },
  oficina: { label: "Taller mecánico", services: ["Revisión", "Cambio de aceite", "Frenos y suspensión"] },
  petshop: { label: "Tienda de mascotas / Veterinaria", services: ["Baño y peluquería", "Consulta veterinaria"] },
  servicos: { label: "Servicios generales", services: ["Cotización sin compromiso"] },
};

const SEG_EN: Record<SegmentId, SegText> = {
  barbearia: { label: "Barbershop", services: ["Haircut", "Beard trim", "Haircut + beard"] },
  salao: { label: "Hair salon", services: ["Haircut", "Blow-dry", "Coloring"] },
  estetica: { label: "Beauty salon", services: ["Facial cleansing", "Eyebrow shaping", "Waxing"] },
  clinica: { label: "Clinic / Health", services: ["Appointments", "Evaluation"] },
  restaurante: { label: "Restaurant", services: ["Lunch", "Delivery"] },
  cafeteria: { label: "Coffee shop / Bakery", services: ["Coffee", "Snacks"] },
  oficina: { label: "Auto repair shop", services: ["Inspection", "Oil change", "Brakes and suspension"] },
  petshop: { label: "Pet store / Veterinary", services: ["Grooming", "Vet appointment"] },
  servicos: { label: "General services", services: ["No-obligation quote"] },
};

const SEG: Record<Lang, Record<SegmentId, SegText>> = { "pt-BR": SEG_PT_BR, "pt-PT": SEG_PT_PT, es: SEG_ES, en: SEG_EN };

/** Rótulo e serviços sugeridos de um segmento no idioma do lead. */
export function segmentText(lang: Lang, id: SegmentId): SegText {
  return (SEG[lang] ?? SEG_PT_BR)[id] ?? SEG_PT_BR.servicos;
}

/* ------------------------------ Horário (OpenStreetMap) ------------------------------ */

type HoursText = { days: Record<string, string>; to: string; closed: string; clock: (h: number, m: string) => string; range: string };

const HOURS_PT: HoursText = {
  days: { Mo: "Seg", Tu: "Ter", We: "Qua", Th: "Qui", Fr: "Sex", Sa: "Sáb", Su: "Dom", PH: "Feriados" },
  to: "a",
  closed: "fechado",
  clock: (h, m) => `${h}h${m === "00" ? "" : m}`,
  range: "–",
};
const HOURS: Record<Lang, HoursText> = {
  "pt-BR": HOURS_PT,
  "pt-PT": HOURS_PT,
  es: { days: { Mo: "Lun", Tu: "Mar", We: "Mié", Th: "Jue", Fr: "Vie", Sa: "Sáb", Su: "Dom", PH: "Festivos" }, to: "a", closed: "cerrado", clock: (h, m) => `${h}:${m}`, range: "–" },
  en: {
    days: { Mo: "Mon", Tu: "Tue", We: "Wed", Th: "Thu", Fr: "Fri", Sa: "Sat", Su: "Sun", PH: "Holidays" },
    to: "to",
    closed: "closed",
    clock: (h, m) => `${h % 12 === 0 ? 12 : h % 12}${m === "00" ? "" : `:${m}`} ${h < 12 || h === 24 ? "am" : "pm"}`,
    range: "–",
  },
};

export function hoursText(lang: Lang): HoursText {
  return HOURS[lang] ?? HOURS_PT;
}

/** Locale do Open Graph (og:locale) do idioma. */
export const OG_LOCALE: Record<Lang, string> = { "pt-BR": "pt_BR", "pt-PT": "pt_PT", es: "es_LA", en: "en_US" };
