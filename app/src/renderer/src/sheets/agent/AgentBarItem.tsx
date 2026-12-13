import { useDashboard } from "../../store/dashboard";
import { agentBar, type BarTone } from "./agentBar";
import { openAgent } from "./openAgent";

const TONE: Record<BarTone, string> = { accent: "text-accent", bright: "text-bright", muted: "text-muted", warn: "text-warn", err: "text-err" };

/** The header's General Agent Chat item: the chains under way, the background runs, or the cards to approve. A click
 *  opens the chat. Hidden while there is nothing to show. */
export function AgentBarItem() {
  const summary = useDashboard((s) => s.state?.agent);
  const bar = agentBar(summary);
  if (!bar) return null;
  return (
    <button type="button" title={bar.title} onClick={() => openAgent()}
      className="cursor-pointer rounded px-1.5 font-mono text-xs hover:bg-row-hover">
      {bar.parts.map((p, i) => <span key={i} className={TONE[p.tone]}>{p.text}</span>)}
    </button>
  );
}
