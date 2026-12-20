import { SIGN_IN_WHERE } from "../agentNotices";
import { useEffect } from "react";
import { useAgentContext } from "../AgentContext";
import { describeSettlement, mergeDescribed } from "../agentDraft";
import { useAgents } from "../agentsStore";
import { useKinds } from "./useKinds";
import { succeed, warn } from "../../../feedback/feedback";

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
    if (r.signIn) { warn(r.signIn.message, SIGN_IN_WHERE); return; }
    if (!r.ok || !r.form) { warn(r.error || "The supervisor couldn't read your text — try again."); return; }
    const kind = kindOf(s.draft.kind);
    if (!kind) return;
    s.update({ ...mergeDescribed(s.draft, kind, r.form), preparedText: asked.text });
    if (r.questions.length) warn("Check these: " + r.questions.join(" · "));
    else succeed("Prepared", "Look it over, then start the agent.");
  }, [view.described, kindOf]);
}
