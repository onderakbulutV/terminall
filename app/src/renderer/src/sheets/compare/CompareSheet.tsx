import { useState } from "react";
import type { ChangesView } from "@shared/changes";
import type { Replies } from "@shared/queries";
import { Segmented, Select } from "../../settings/controls";
import { useDashboard } from "../../store/dashboard";
import { ChangeList } from "../changes/ChangeList";
import { DiffView } from "../changes/DiffView";
import type { SheetProps } from "../registry";
import { Turns } from "../replies/Turns";
import { useQuery } from "../useQuery";
import { COMPARE_TURNS, compareChoices } from "./compareLogic";

type Side = "left" | "right";
type Tab = "replies" | "changes";
const TABS: [Tab, string][] = [["replies", "Replies"], ["changes", "Git changes"]];

/** Two sessions side by side: their last replies, or their git changes with a file's diff under each list. */
export function CompareSheet({ args }: SheetProps) {
  const [pair, setPair] = useState<Record<Side, string>>({ left: String(args.left ?? ""), right: String(args.right ?? "") });
  const [tab, setTab] = useState<Tab>("replies");
  const rows = useDashboard((s) => s.state?.sessions ?? []);
  const choices = compareChoices(rows, [pair.left, pair.right]);

  return (
    <div className="flex h-full flex-col px-4 py-2">
      <div className="mb-2 grid shrink-0 grid-cols-[1fr_1fr_auto] items-center gap-3">
        {(["left", "right"] as const).map((side) => (
          <Select key={side} aria-label={side === "left" ? "Left session" : "Right session"} value={pair[side]}
            onChange={(e) => setPair({ ...pair, [side]: e.target.value })}>
            {choices.map((c) => <option key={c.sid} value={c.sid}>{c.label}</option>)}
          </Select>
        ))}
        <Segmented<Tab> items={TABS} value={tab} onChange={(t) => setTab(t)} label="Compare" />
      </div>
      {tab === "replies" ? <ComparedReplies left={pair.left} right={pair.right} />
        : <ComparedChanges left={pair.left} right={pair.right} />}
    </div>
  );
}

function ComparedReplies({ left, right }: Record<Side, string>) {
  const loaded = useQuery("compareReplies", { left, right });
  if (loaded.state !== "ready") return <Status loaded={loaded} />;
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
      {(["left", "right"] as const).map((side) => <RepliesColumn key={side} replies={loaded.value[side]} />)}
    </div>
  );
}

function RepliesColumn({ replies }: { replies: Replies | null }) {
  if (!replies) return <p className="text-body text-muted">No replies view for this row</p>;
  return (
    <div className="min-h-0 overflow-y-auto">
      <p className="mb-2 text-body font-medium text-bright">{replies.title}</p>
      <Turns replies={replies} turns={replies.turns.slice(-COMPARE_TURNS)} />
      {!replies.turns.length && <p className="text-body text-muted">No replies yet</p>}
    </div>
  );
}

function ComparedChanges({ left, right }: Record<Side, string>) {
  const loaded = useQuery("compareChanges", { left, right });
  if (loaded.state !== "ready") return <Status loaded={loaded} />;
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
      {(["left", "right"] as const).map((side) => <ChangesColumn key={`${side}:${left}:${right}`} view={loaded.value[side]} />)}
    </div>
  );
}

function ChangesColumn({ view }: { view: ChangesView }) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <div className="flex min-h-0 flex-col">
      <p className="mb-1 shrink-0 text-body font-medium text-bright">{view.title}</p>
      <div className="max-h-[40%] min-h-0 shrink-0 overflow-y-auto">
        <ChangeList view={view} chosen={chosen} onChoose={setChosen} onOpen={setChosen} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto border-t border-border">
        {chosen && <DiffView id={chosen} />}
      </div>
    </div>
  );
}

function Status({ loaded }: { loaded: { state: "loading" } | { state: "error"; error: string } }) {
  return loaded.state === "loading" ? <p className="text-body text-muted">Loading…</p>
    : <p className="text-body text-err">{loaded.error}</p>;
}
