import { useEffect } from "react";
import { notify } from "../../../store/toasts";
import { useAgentContext } from "../AgentContext";
import { describeSettlement, mergeDescribed } from "../agentDraft";
import { useAgents } from "../agentsStore";
import { useKinds } from "./useKinds";

/** Fills in the draft once the supervisor has read your text (Fill in with AI): only the draft it was asked for, and
 *  never over what you set yourself. */
export function useDescribeSettlement(): void {
  const { view } = useAgentContext();
  const { kindOf } = useKinds();
  useEffect(() => {
    const s = useAgents.getState();
    const r = describeSettlement(s.describing, view.described);
    if (!r || !s.describing) return;
    const asked = s.describing;
    s.set({ describing: null });
    if (!s.draft || s.draftSerial !== asked.draft) return;     // that draft was started or replaced: nothing to fill
    if (!r.ok || !r.form) { notify(r.error || "The supervisor couldn't read your text — try again.", "warning", 6); return; }
    const kind = kindOf(s.draft.kind);
    if (!kind) return;
    s.update({ ...mergeDescribed(s.draft, kind, r.form), preparedText: asked.text });
    if (r.questions.length) notify("Check these: " + r.questions.join(" · "), "warning", 10);
    else notify("Prepared — look it over, then start the agent", "information", 4);
  }, [view.described, kindOf]);
}
