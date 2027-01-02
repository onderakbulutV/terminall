// Every call the window makes to the agents (shared/agent.ts AgentActions). What the page sends is untrusted: anything that isn't the expected type reads as empty.
import type { AgentActionArgs, AgentActionKind, AgentActionResult } from "@shared/agent";
import { isObject } from "../json";
import { OFF, type AgentService } from "./agentService";
import { thousands } from "./clockText";
import { MAX_DESCRIPTION } from "./protocol";
import { cpLen } from "./text";

type Handlers = { [K in AgentActionKind]: (s: AgentService, args: AgentActionArgs<K>) =>
  AgentActionResult<K> | Promise<AgentActionResult<K>> };

/** A value from the page as text ("" when it isn't text). */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export const handlers: Handlers = {
  agentEdit: (s, { cardId, fields }) => s.chat.edit(text(cardId), isObject(fields) ? fields : {}),
  agentProject: (s, { cardId, root }) => s.chat.chooseProject(text(cardId), text(root)),
  agentTarget: (s, { cardId, sid }) => s.chat.chooseTarget(text(cardId), text(sid)),
  agentRemove: (s, { cardId }) => s.chat.remove(text(cardId)),
  agentApprove: (s, { cardId, prompt, sid, retry }) => {
    const { ok, why, card } = s.chat.approve(text(cardId), retry === true, [text(prompt), text(sid)]);
    if (!ok || !card) return { error: why };
    s.agents.approvedByYou(card);
    s.send([card]);
    return { ok: true };
  },
  agentRunAnswer: (s, { cardId, approvalId, allow }) => s.chat.answerRun(text(cardId), text(approvalId), allow === true),
  agentRunStop: (s, { cardId }) => s.chat.stopRun(text(cardId)),
  agentsDescribe: (s, args) => {
    if (!s.enabled) return { error: OFF };
    const description = text(args.text).trim();
    if (!description) return { error: "Describe the agent first." };
    if (cpLen(description) > MAX_DESCRIPTION) {
      return { error: `The description is ${thousands(cpLen(description))} characters; the limit is ${thousands(MAX_DESCRIPTION)}.` };
    }
    const id = s.newId();
    s.background(() => s.agents.describe(description, id), () => "");
    return { started: true, id };
  },
  agentsCreate: (s, { data }) => (s.enabled ? s.agents.create(isObject(data) ? data : {}) : { error: OFF }),
  agentsReply: (s, { id, text: reply }) => s.agents.reply(text(id), text(reply)),
  agentsSteer: (s, { id, text: words }) => s.agents.steer(text(id), text(words)),
  agentsPause: (s, { id, paused }) => s.agents.pause(text(id), paused === true),
  agentsMode: (s, { id, mode }) => s.agents.setMode(text(id), text(mode)),
  agentsGithub: (s, { id, github }) => s.agents.setGithub(text(id), text(github)),
  agentsProject: (s, { root, allow }) => ({ ok: true, commands: s.project(text(root), Array.isArray(allow) ? allow.map(text) : []) }),
  agentsStop: (s, { id }) => s.agents.stop(text(id)),
  agentsRemove: (s, { id }) => s.agents.remove(text(id)),
  agentTypeSave: (s, { data }) => {
    const { type, problem } = s.agents.types.put(isObject(data) ? data : {});
    if (!type) return { error: problem };
    return problem ? { ok: true, id: type.id, warning: problem } : { ok: true, id: type.id };
  },
  agentTypeDelete: (s, { id }) => {
    const why = s.agents.types.delete(text(id));
    return why ? { error: why } : { ok: true };
  },
  agentsPullDraft: (s, { id }) => (s.deliveries ? s.deliveries.draft(text(id)) : { error: NO_DELIVERY }),
  agentsDeliver: (s, { id, title, body }) => (s.deliveries ? s.deliveries.deliver(text(id), text(title), text(body)) : { error: NO_DELIVERY }),
  agentsPullRefresh: (s, { id }) => (s.deliveries ? s.deliveries.refresh(text(id)) : { error: NO_DELIVERY }),
  agentsPullReady: (s, { id }) => (s.deliveries ? s.deliveries.ready(text(id)) : { error: NO_DELIVERY }),
  agentsPullMerge: (s, { id }) => (s.deliveries ? s.deliveries.merge(text(id)) : { error: NO_DELIVERY }),
  agentsPullWatch: (s, { id, on }) => (s.deliveries ? s.deliveries.watch(text(id), on === true) : { error: NO_DELIVERY }),
  agentsPullPushFix: (s, { id }) => (s.deliveries ? s.deliveries.pushFix(text(id)) : { error: NO_DELIVERY }),
  agentsPullFixConflicts: (s, { id }) => (s.deliveries ? s.deliveries.fixConflicts(text(id)) : { error: NO_DELIVERY }),
  agentsPullRerun: (s, { id }) => (s.deliveries ? s.deliveries.rerun(text(id)) : { error: NO_DELIVERY }),
  agentsNotes: (s, { root }) => s.notesOf(text(root))?.read(text(root)) ?? { error: NO_NOTES },
  agentsNotesSave: (s, { root, text: words, version, force }) =>
    s.notesOf(text(root))?.save(text(root), text(words), text(version), force === true) ?? { error: NO_NOTES },
  agentsNoteKeep: (s, { id, note, text: words }) => s.agents.keepNote(text(id), text(note), text(words)),
  agentsNoteDismiss: (s, { id, note }) => s.agents.dismissNote(text(id), text(note)),
};

const NO_NOTES = "That project isn't in Notes any more.";

const NO_DELIVERY = "terminALL can't reach GitHub from here.";

/** Answers one call; an unknown one, or arguments that aren't an object, is an error the window shows. */
export async function agentAction(service: AgentService, kind: string, args: unknown): Promise<unknown> {
  const handler = (handlers as Record<string, ((s: AgentService, a: unknown) => unknown) | undefined>)[kind];
  if (!handler) return { error: `Unknown call ${kind}.` };
  try {
    return await handler(service, isObject(args) ? args : {});
  } catch (e) {                                  // only its type: what the call carried stays out of the message
    return { error: `That didn't work: something went wrong unexpectedly (${e instanceof Error ? e.name : typeof e}).` };
  }
}
