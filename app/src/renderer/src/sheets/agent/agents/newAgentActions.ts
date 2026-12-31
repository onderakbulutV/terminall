// Starting a new agent, and asking the supervisor to fill in its draft: each acts on the draft as it was when you
// clicked, and leaves a draft you started afresh meanwhile alone.
import { agentName } from "@shared/agents";
import { call, failed } from "../agentApi";
import { draftPayload, formProblem, freshDraft } from "../agentDraft";
import type { AgentKind } from "../agentKinds";
import { useAgents } from "../agentsStore";
import { askToChoose } from "../../../dialogs/confirm";
import { succeed, warn } from "../../../feedback/feedback";

/** Starts the agent from the draft; once started, the draft starts afresh and the new agent is shown. */
export async function startAgent(kind: AgentKind, reload: () => Promise<void>): Promise<void> {
  const s = useAgents.getState();
  const d = s.draft;
  if (s.creating || !d) return;
  const payload = draftPayload(d, kind);
  const problem = formProblem(payload, kind);
  if (problem) { warn(problem); return; }
  const serial = s.draftSerial;
  s.set({ creating: true });
  if (payload.mode !== "ask" && !(await askedProject(payload.projects[0]))) { useAgents.getState().set({ creating: false }); return; }
  const r = await call("agentsCreate", { data: { ...payload } });
  useAgents.getState().set({ creating: false });
  if (failed(r) || !("id" in r)) { warn(failed(r) ? r.error : "The agent couldn't be started — try again."); return; }
  const now = useAgents.getState();
  if (now.draftSerial === serial) now.freshDraft(freshDraft(kind));    // the draft that was sent: done with it
  now.set({ selected: r.id, pending: r.id });
  succeed(payload.autoName ? "Agent started" : `“${payload.name}” started`, "It is planning its first step.");
  await reload();
}

/** While you are still here: whether the project may run its own commands, which auto mode never allows for you. False: don't start. */
async function askedProject(root: string): Promise<boolean> {
  const r = await call("agentsProject", { root, allow: [] });
  if (failed(r) || !("commands" in r) || !r.commands.length) return true;
  const both = r.commands.length > 1;
  const choice = await askToChoose({ title: "Allow this project's own commands?", confirm: "Allow and start", other: "Start without them",
    body: "Its files make the coding agents run these by themselves, without asking. Allowed, they run now and next time, until they change.",
    code: r.commands.map((c) => (both ? `${agentName(c.agent)}\n${c.text}` : c.text)).join("\n\n") });
  if (choice === "confirm") await call("agentsProject", { root, allow: r.commands.map((c) => c.key) });
  return choice !== "cancel";
}

/** Asks the supervisor to read your text; useDescribeSettlement fills the draft in once it has. */
export async function prepareWithAI(reload: () => Promise<void>): Promise<void> {
  const s = useAgents.getState();
  const text = s.draft?.text.trim() ?? "";
  if (!text) { warn("Write what the agent should do first"); return; }
  if (s.describing) return;
  const mine = { id: null as string | null, text, draft: s.draftSerial };
  s.set({ describing: mine });
  const r = await call("agentsDescribe", { text });
  if (useAgents.getState().describing !== mine) return;
  if (failed(r) || !("id" in r)) {
    useAgents.getState().set({ describing: null });
    warn(failed(r) ? r.error : "Your text couldn't be handed over — try again.");
    return;
  }
  useAgents.getState().set({ describing: { ...mine, id: r.id } });
  await reload();
}
