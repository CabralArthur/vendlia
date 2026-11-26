# Vendlia autônoma — design

Data: 2026-11-26. Aprovado pelo operador na conversa ("Sim, quero isso, aplique tudo da melhor forma, moderno e bonito").

## Intenção
O operador usa a Vendlia sozinho, para gerar renda vendendo sites. Ele não quer configurar nada: a IA decide onde procurar clientes (no mundo todo), o que escrever, quando enviar e como negociar. Ele acompanha os agentes conversando com os clientes e fecha a venda quando o Fechamento entrega o lead.

## Objetivos
- Funcionar em vários países, cada lead no idioma, moeda, telefone e fuso dele (plano parte 1: `docs/superpowers/plans/2026-11-26-vendas-no-mundo.md`).
- A IA escreve a primeira mensagem de cada lead; horário de envio e ritmo são automáticos.
- Painel com quatro telas: **Visão geral**, **Inbox**, **Agentes**, **Leads**. Somem Prospecção, Configurações e "Como funciona" do menu.
- Visual novo, escuro, moderno, inspirado na smsvex.com (não cópia).

## Não-objetivos
- Planos, cobrança, teste grátis (já removidos na branch `feat/sem-planos`).
- Vários usuários/equipe.
- App mobile.

## Anti-objetivos (falha mesmo funcionando)
- Mandar mensagem fria fora do horário do lead ou acima do aquecimento do número.
- Falar preço em moeda errada ou abaixo do piso.
- Esconder do operador o que os agentes estão fazendo.

## Decisões
- **Autonomia:** mestre único "Ligar / Pausar" na página Agentes. Todos os agentes ligados por padrão. Limites (aquecimento, por hora, por dia, 10 frios/dia por país fora do BR, horário 9–18 no fuso do lead) são travas fixas, sem tela.
- **Países:** todos ligados por padrão exceto Portugal (GDPR). Uma linha de chips em Agentes permite desligar um país. É a única "configuração" que sobra, além do preço.
- **Preço:** padrão por moeda (BRL 497 + 49/mês, USD 299 + 29/mês, EUR 279 + 27/mês); editável em Agentes, nunca obrigatório.
- **Primeira mensagem:** escrita pela IA para cada lead, no idioma dele, com o link do site e a saída (SAIR/STOP/BAJA). Sem IA, usa o texto padrão do idioma.
- **WhatsApp:** a conexão (QR, status, pausar número) e o número do operador para alertas passam para a página Agentes.
- **Studio:** sai do menu; continua acessível pela página do lead.
- **Home pública:** `/` manda para `/dashboard` (logado) ou `/login`.
- **Visual:**
  - Tema escuro.
  - Fundo `#09080d`. Superfícies em neutros arroxeados: `#0b0812`, `#17141e`, `#26232d`. Bordas `#26232d` e `#413e47`.
  - Texto `#f7f6f9`. Texto secundário `#a4a1ab`.
  - Marca violeta `#9021f5`, com hover `#a540f6` e versão suave `#2c1c45`. Sinal "ao vivo" em verde `#21c25e`. Perigo `#f04438`.
  - Fontes: Archivo no texto, Outfit nos títulos, JetBrains Mono nos números, via `next/font/google`.
  - Navegação no topo com quatro abas, indicador "● ao vivo" e menu do usuário.
  - Números grandes com legenda pequena.
  - Cantos de 12–16 px, bordas de 1 px. Sem sombras pesadas, com um brilho violeta sutil nos destaques.
- **Visão geral:**
  ```
  ┌ Vendlia   Visão geral · Inbox · Agentes · Leads              ● ao vivo ┐
  │ Leads hoje │ Contatos hoje │ Respostas │ Prontos p/ fechar │ Vendas mês │
  │ [escritório: 5 agentes nas mesas, balões com o que estão fazendo]      │
  │ Conversas agora ─────────────────── │ Prontos para fechar (você) ───── │
  │ Negociador ↔ Barbearia X 🇲🇽 "..."  │ 💰 Clínica Y · US$ 299 · abrir   │
  └─────────────────────────────────────────────────────────────────────────┘
  ```

## Fica para quem constrói
Componentes exatos, microinterações, estados vazios, responsividade, desde que siga o tema e as quatro telas.
