import { AGENTS, type AgentId } from "@/lib/agents";
import type { AgentStatus } from "@/server/agents/status";

/** Seated pixel character, 16 columns. Letters map to PALETTE; "." is transparent. */
const SPRITE = [
  "................",
  "................",
  ".....hhhhhh.....",
  "....hhhhhhhh....",
  "....hsssssshh...".slice(0, 16),
  "....sseessees...".slice(0, 16),
  "....ssssssss....",
  ".....ssssss.....",
  "......ssss......",
  "...cccccccccc...",
  "..cccccccccccc..",
  "..cccccccccccc..",
  "..ccscccccccsc..",
  "..cccccccccccc..",
];

type Look = { shirt: string; hair: string; extra: [number, number, string][] };

/** One shirt tone per agent plus a small detail so they are told apart at a glance. */
const LOOK: Record<AgentId, Look> = {
  // Pesquisador: blue shirt, glasses
  researcher: { shirt: "#3b82f6", hair: "#5b3a1e", extra: [[4, 5, "#09080d"], [5, 5, "#09080d"], [10, 5, "#09080d"], [11, 5, "#09080d"]] },
  // Filtro: green shirt, cap
  filter: { shirt: "#22a06b", hair: "#3a2414", extra: [[4, 2, "#f04438"], [5, 2, "#f04438"], [6, 2, "#f04438"], [7, 2, "#f04438"], [8, 2, "#f04438"], [9, 2, "#f04438"], [10, 2, "#f04438"], [11, 2, "#f04438"], [11, 3, "#f04438"], [12, 3, "#f04438"]] },
  // Contato: orange shirt, headset
  outreach: { shirt: "#f08c2e", hair: "#8a4b14", extra: [[3, 4, "#09080d"], [3, 5, "#09080d"], [3, 6, "#09080d"], [4, 6, "#09080d"], [12, 4, "#09080d"]] },
  // Negociador: purple shirt, tie
  negotiator: { shirt: "#a540f6", hair: "#2a1a0e", extra: [[7, 9, "#f7f6f9"], [8, 9, "#f7f6f9"], [7, 10, "#f04438"], [8, 10, "#f04438"], [7, 11, "#f04438"], [8, 11, "#f04438"]] },
  // Fechamento: teal shirt, gold badge
  closer: { shirt: "#14b8a6", hair: "#c9a227", extra: [[10, 11, "#fbbf24"], [11, 11, "#fbbf24"], [10, 12, "#fbbf24"], [11, 12, "#fbbf24"]] },
};

const SKIN = "#f1c6a0";

function Pixels({ rows, colors }: { rows: string[]; colors: Record<string, string> }) {
  return (
    <>
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) => (colors[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={colors[ch]} /> : null)),
      )}
    </>
  );
}

const CHAIR = ["................", "................", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk...", "...kkkkkkkkkk..."];

function Seat({ agent, state }: { agent: AgentId; state: AgentStatus["state"] }) {
  const look = LOOK[agent];
  return (
    <svg viewBox="0 0 16 20" shapeRendering="crispEdges" aria-hidden="true" className="agent-office-svg" style={{ imageRendering: "pixelated" }}>
      <Pixels rows={CHAIR} colors={{ k: "#413e47" }} />
      {state !== "off" && (
        <g className={state === "working" ? "agent-office-typing" : undefined}>
          <Pixels rows={SPRITE} colors={{ h: look.hair, s: SKIN, e: "#09080d", c: look.shirt }} />
          {look.extra.map(([x, y, fill]) => <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />)}
        </g>
      )}
      {/* desk: top, monitor and legs */}
      <rect x={1} y={14} width={14} height={2} fill="#5a4a6e" />
      <rect x={1} y={16} width={14} height={1} fill="#3a3046" />
      <rect x={2} y={17} width={1} height={3} fill="#3a3046" />
      <rect x={13} y={17} width={1} height={3} fill="#3a3046" />
      <rect x={10} y={10} width={5} height={4} fill="#26232d" />
      <rect x={11} y={11} width={3} height={2} fill={state === "working" ? "#21c25e" : state === "error" ? "#f04438" : "#413e47"} className={state === "working" ? "agent-office-screen" : undefined} />
    </svg>
  );
}

const STATE_LABEL: Record<AgentStatus["state"], string> = {
  off: "desligado, cadeira vazia",
  idle: "em espera",
  working: "trabalhando",
  error: "com erro",
};

function short(text: string, max = 60) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function AgentOffice({ statuses }: { statuses: AgentStatus[] }) {
  return (
    <section aria-label="Escritório dos agentes" className="agent-office mb-6 overflow-x-auto rounded-[var(--radius,12px)] border border-[var(--line)] bg-[var(--surface)] px-4 pb-4 pt-3 scroll-thin">
      <ul className="m-0 flex min-w-[34rem] list-none justify-between gap-2 p-0">
        {statuses.map((st) => {
          const label = AGENTS[st.agent].label;
          const text = st.state === "working" && st.lastAction ? short(st.lastAction) : null;
          const desc = `${label}: ${STATE_LABEL[st.state]}${text ? `. ${text}` : ""}`;
          return (
            <li key={st.agent} className="flex min-w-0 flex-1 flex-col items-center" title={desc} aria-label={desc}>
              <div className="flex h-14 w-full items-end justify-center">
                {text && <span className="agent-office-balloon max-w-full">{text}</span>}
                {st.state === "error" && <span className="agent-office-balloon agent-office-balloon-error">!</span>}
              </div>
              <Seat agent={st.agent} state={st.state} />
              <span className="mt-1 text-[0.75rem] font-semibold">{label}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
