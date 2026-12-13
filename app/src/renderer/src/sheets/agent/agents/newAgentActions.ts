// Starting a new agent, and asking the supervisor to fill in its draft: each acts on the draft as it was when you
// clicked, and leaves a draft you started afresh meanwhile alone.
import { notify } from "../../../store/toasts";
import { call, failed } from "../agentApi";
import { draftPayload, formProblem, freshDraft } from "../agentDraft";
import type { AgentKind } from "../agentKinds";
import { useAgents } from "../agentsStore";

/** Starts the agent from the draft; once started, the draft starts afresh and the new agent is shown. */
export async function startAgent(kind: AgentKind, reload: () => Promise<void>): Promise<void> {
  const s = useAgents.getState();
  const d = s.draft;
  if (s.creating || !d) return;
  const payload = draftPayload(d, kind);
  const problem = formProblem(payload, kind);
  if (problem) { notify(problem, "warning", 5); return; }
  const serial = s.draftSerial;
  s.set({ creating: true });
  const r = await call("agentsCreate", { data: { ...payload } });
  useAgents.getState().set({ creating: false });
  if (failed(r) || !("id" in r)) { notify(failed(r) ? r.error : "The agent couldn't be started — try again.", "warning", 6); return; }
  const now = useAgents.getState();
  if (now.draftSerial === serial) now.freshDraft(freshDraft(kind));    // the draft that was sent: done with it
  now.set({ selected: r.id, pending: r.id });
  notify(`“${payload.name}” started — it is planning its first step`, "information", 4);
  await reload();
}

/** Asks the supervisor to read your text; useDescribeSettlement fills the draft in once it has. */
export async function prepareWithAI(reload: () => Promise<void>): Promise<void> {
  const s = useAgents.getState();
  const text = s.draft?.text.trim() ?? "";
  if (!text) { notify("Write what the agent should do first", "warning", 3); return; }
  if (s.describing) return;
  const mine = { id: null as string | null, text, draft: s.draftSerial };
  s.set({ describing: mine });
  const r = await call("agentsDescribe", { text });
  if (useAgents.getState().describing !== mine) return;
  if (failed(r) || !("id" in r)) {
    useAgents.getState().set({ describing: null });
    notify(failed(r) ? r.error : "Your text couldn't be handed over — try again.", "warning", 6);
    return;
  }
  useAgents.getState().set({ describing: { ...mine, id: r.id } });
  await reload();
}
