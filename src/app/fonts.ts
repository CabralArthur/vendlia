import { Archivo, JetBrains_Mono, Outfit } from "next/font/google";

/* Fontes do painel. Só os layouts do Vendlia (painel, login, páginas públicas) aplicam
   estas variáveis, então os sites dos clientes não carregam nem herdam estas fontes. */
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

/** Classe do invólucro do tema escuro: aplica o tema (.vd-app) e as variáveis das fontes. */
export const appTheme = `vd-app ${archivo.variable} ${outfit.variable} ${jetbrains.variable}`;
