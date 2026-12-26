import { useDashboard } from "../../store/dashboard";
import { agentBar, type BarTone } from "./agentBar";
import { openAgents } from "./openAgent";

const TONE: Record<BarTone, string> = { accent: "text-accent", bright: "text-bright", muted: "text-muted", warn: "text-warn", err: "text-err" };

/** The status bar's Agents item: the agents' steps running in the background and what they ask. A click opens
 *  Agents. Hidden while nothing runs. */
export function AgentBarItem() {
  const summary = useDashboard((s) => s.state?.agent);
  const bar = agentBar(summary);
  if (!bar) return null;
  return (
    <button type="button" title={bar.title} onClick={openAgents}
      className="cursor-pointer rounded px-1.5 font-mono text-body hover:bg-row-hover">
      {bar.parts.map((p, i) => <span key={i} className={TONE[p.tone]}>{p.text}</span>)}
    </button>
  );
}
