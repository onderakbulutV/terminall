import type { EntryView } from "@shared/timeline";
import { entryFacts, KIND_ICON, outputLabel } from "./timelineLogic";

const PROVIDER_TONE: Record<string, string> = { Claude: "text-accent", Codex: "text-ok", Terminal: "text-cyan" };
const KIND_TONE: Record<string, string> = { error: "text-err", prompt: "text-bright", reply: "text-text", sent: "text-blue", status: "text-muted" };

interface Props {
  entry: EntryView;
  active: boolean;
  open: boolean;
  /** The head row was clicked: highlight the entry and open or close it. */
  onToggle(): void;
}

/** One entry: a line with its time, provider, session, project and title; open, its facts, detail and output. */
export function TimelineEntry({ entry: x, active, open, onToggle }: Props) {
  const failed = x.kind === "error" || x.failed;
  return (
    <li data-active={active} className={`border-b border-border/60 ${active ? "bg-accent/10" : ""}`}>
      {/* only the head row opens and closes it: clicks and selections inside the details stay there */}
      <div onClick={onToggle} className="flex cursor-pointer items-baseline gap-2 px-2 py-1 font-mono text-body hover:bg-row-hover">
        <span className="w-24 shrink-0 text-faint">{x.time}</span>
        <span className={`w-16 shrink-0 ${PROVIDER_TONE[x.provider] ?? "text-faint"}`}>{x.provider || "—"}</span>
        <span className="w-28 shrink-0 truncate text-bright" title={x.session}>{x.session || "—"}</span>
        <span className="w-24 shrink-0 truncate text-muted" title={x.project}>{x.project || "no project"}</span>
        <span className={`w-4 shrink-0 ${KIND_TONE[x.kind] ?? "text-accent"}`}>{KIND_ICON[x.kind] ?? "•"}</span>
        <span className={`min-w-0 flex-1 truncate ${KIND_TONE[x.kind] ?? "text-text"}`} title={x.title}>{(x.agent ? "⤷ " : "") + x.title}</span>
        {x.folder && <span className="shrink-0 text-faint">{x.folder}</span>}
        {x.status && <span className={`shrink-0 ${failed ? "text-err" : "text-muted"}`}>{x.status}</span>}
      </div>
      {open && <EntryDetails x={x} />}
    </li>
  );
}

function EntryDetails({ x }: { x: EntryView }) {
  const label = outputLabel(x);
  return (
    <div className="flex flex-col gap-1.5 px-4 pt-1 pb-3 text-body">
      <p className="flex flex-wrap gap-x-4">
        {entryFacts(x).map(([k, v]) => (
          <span key={k}><span className="text-muted">{k} </span><span className={v ? "text-text" : "text-faint"}>{v || "unknown"}</span></span>
        ))}
      </p>
      {x.detail && <pre className="max-h-60 overflow-auto rounded-md bg-panel p-2 font-mono whitespace-pre-wrap text-text">{x.detail}</pre>}
      {label && <p className="text-muted">{label}</p>}
      {x.output && <pre className="max-h-80 overflow-auto rounded-md bg-panel p-2 font-mono whitespace-pre-wrap text-text">{x.output}</pre>}
    </div>
  );
}
