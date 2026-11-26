import type { TemplateId } from "../db/schema";
import type { Lang } from "@/lib/markets";

export type SegmentId =
  | "barbearia"
  | "salao"
  | "estetica"
  | "clinica"
  | "restaurante"
  | "cafeteria"
  | "oficina"
  | "petshop"
  | "servicos";

export type Segment = {
  id: SegmentId;
  label: string;
  template: TemplateId;
  priority: boolean;
  osm: string[]; // Overpass tag filters
  /** Termo da busca no Google Maps, no idioma do mercado. */
  googleQuery: Record<Lang, string>;
  defaultServices: string[]; // only used as *suggestions* pending review, never published unverified
};

export const SEGMENTS: Segment[] = [
  {
    id: "barbearia",
    label: "Barbearia",
    template: "barber",
    priority: true,
    osm: ['["shop"="hairdresser"]["hairdresser"~"barber|men"]', '["shop"="barber"]', '["shop"="hairdresser"]["name"~"[Bb]arb"]'],
    googleQuery: { "pt-BR": "barbearia", "pt-PT": "barbearia", es: "barbería", en: "barbershop" },
    defaultServices: ["Corte de cabelo", "Barba", "Corte + barba"],
  },
  {
    id: "salao",
    label: "Salão de beleza",
    template: "barber",
    priority: true,
    osm: ['["shop"="hairdresser"]'],
    googleQuery: { "pt-BR": "salão de beleza", "pt-PT": "salão de cabeleireiro", es: "salón de belleza", en: "hair salon" },
    defaultServices: ["Corte", "Escova", "Coloração"],
  },
  {
    id: "estetica",
    label: "Estética",
    template: "aesthetics",
    priority: true,
    osm: ['["shop"="beauty"]', '["beauty"]'],
    googleQuery: { "pt-BR": "clínica de estética", "pt-PT": "clínica de estética", es: "centro de estética", en: "beauty salon" },
    defaultServices: ["Limpeza de pele", "Design de sobrancelhas", "Depilação"],
  },
  {
    id: "clinica",
    label: "Clínica / Saúde",
    template: "aesthetics",
    priority: false,
    osm: ['["amenity"="dentist"]', '["amenity"="clinic"]', '["healthcare"="physiotherapist"]'],
    googleQuery: { "pt-BR": "clínica", "pt-PT": "clínica", es: "clínica", en: "clinic" },
    defaultServices: ["Consultas", "Avaliação"],
  },
  {
    id: "restaurante",
    label: "Restaurante",
    template: "food",
    priority: false,
    osm: ['["amenity"="restaurant"]', '["amenity"="fast_food"]'],
    googleQuery: { "pt-BR": "restaurante", "pt-PT": "restaurante", es: "restaurante", en: "restaurant" },
    defaultServices: ["Almoço", "Delivery"],
  },
  {
    id: "cafeteria",
    label: "Cafeteria / Padaria",
    template: "food",
    priority: false,
    osm: ['["amenity"="cafe"]', '["shop"="bakery"]', '["shop"="pastry"]'],
    googleQuery: { "pt-BR": "cafeteria", "pt-PT": "café", es: "cafetería", en: "coffee shop" },
    defaultServices: ["Cafés", "Lanches"],
  },
  {
    id: "oficina",
    label: "Oficina mecânica",
    template: "auto",
    priority: true,
    osm: ['["shop"="car_repair"]', '["shop"="tyres"]', '["shop"="motorcycle_repair"]', '["craft"="car_repair"]'],
    googleQuery: { "pt-BR": "oficina mecânica", "pt-PT": "oficina auto", es: "taller mecánico", en: "auto repair shop" },
    defaultServices: ["Revisão", "Troca de óleo", "Freios e suspensão"],
  },
  {
    id: "petshop",
    label: "Pet shop / Veterinária",
    template: "services",
    priority: true,
    osm: ['["shop"="pet"]', '["shop"="pet_grooming"]', '["amenity"="veterinary"]'],
    googleQuery: { "pt-BR": "pet shop", "pt-PT": "loja de animais", es: "tienda de mascotas", en: "pet store" },
    defaultServices: ["Banho e tosa", "Consulta veterinária"],
  },
  {
    id: "servicos",
    label: "Serviços gerais",
    template: "services",
    priority: false,
    osm: ['["shop"="laundry"]', '["shop"="dry_cleaning"]', '["craft"="electrician"]', '["craft"="plumber"]', '["shop"="tailor"]'],
    googleQuery: { "pt-BR": "prestador de serviços", "pt-PT": "prestador de serviços", es: "servicios profesionales", en: "local services" },
    defaultServices: ["Orçamento sem compromisso"],
  },
];

export const segmentById = (id: string) => SEGMENTS.find((s) => s.id === id) ?? SEGMENTS[SEGMENTS.length - 1]!;

export const UF_DDD: Record<string, string> = {
  PE: "81", SP: "11", RJ: "21", MG: "31", BA: "71", CE: "85", PR: "41", RS: "51", SC: "48", GO: "62",
  DF: "61", PA: "91", AM: "92", MA: "98", PB: "83", RN: "84", AL: "82", SE: "79", PI: "86", ES: "27",
  MT: "65", MS: "67", TO: "63", RO: "69", AC: "68", AP: "96", RR: "95",
};

export const UF_NAME: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins",
};
