// Every call the window makes to General Agent Chat and the agents (shared/agent.ts AgentActions), as Python's
// bridge answered it. What the page sends is untrusted: anything that isn't the expected type reads as empty.
import type { AgentActionArgs, AgentActionKind, AgentActionResult } from "@shared/agent";
import { isObject } from "../json";
import { OFF, type AgentService } from "./agentService";
import { thousands } from "./clockText";
import { ASK_EACH, ON_ITS_OWN } from "./missions";
import { MAX_DESCRIPTION } from "./protocol";
import { cpLen } from "./text";

type Handlers = { [K in AgentActionKind]: (s: AgentService, args: AgentActionArgs<K>) =>
  AgentActionResult<K> | Promise<AgentActionResult<K>> };

/** A value from the page as text ("" when it isn't text). */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

const handlers: Handlers = {
  agentDraft: (s, { request }) => {
    if (!s.enabled) return { error: OFF };
    const clean = text(request).trim();
    if (!clean) return { error: "Write a request first." };
    if (s.chat.drafting) return { error: "Still drafting the previous request." };
    const id = s.newId();
    s.background(async () => s.notices.drafted(await s.chat.draft(clean, id)),
      (e) => `Drafting failed unexpectedly (${e instanceof Error ? e.name : typeof e}). Your request is still in the field: try again.`);
    return { started: true, id };
  },
  agentEdit: (s, { cardId, fields }) => s.chat.edit(text(cardId), isObject(fields) ? fields : {}),
  agentProject: (s, { cardId, root }) => s.chat.chooseProject(text(cardId), text(root)),
  agentTarget: (s, { cardId, sid }) => s.chat.chooseTarget(text(cardId), text(sid)),
  agentRemove: (s, { cardId }) => s.chat.remove(text(cardId)),
  agentRemoveChain: (s, { chain }) => s.chat.removeChain(text(chain)),
  agentApprove: (s, { cardId, prompt, sid, retry }) => {
    const { ok, why, card } = s.chat.approve(text(cardId), retry === true, [text(prompt), text(sid)]);
    if (!ok || !card) return { error: why };
    s.send([card]);
    return { ok: true };
  },
  agentApproveReady: (s, { shown }) => {
    const rows = (Array.isArray(shown) ? shown : []).filter((r) => Array.isArray(r) && r.length === 3);
    const cards = s.chat.approveReady(new Map(rows.map((r) => [text(r[0]), [text(r[1]), text(r[2])] as [string, string]])));
    if (cards.length) {
      s.send(cards);
      return { approved: cards.length };
    }
    const paused = s.chat.paused();
    return paused ? { approved: 0, error: paused.reason } : { approved: 0 };
  },
  agentApproveChain: (s, { chain, mode, revision }) => {
    const { ok, why, send } = s.chat.approveChain(text(chain), text(mode), text(revision));
    if (!ok) return { error: why };
    s.send(send);
    return { ok: true, sending: send.length };
  },
  agentRunAnswer: (s, { cardId, approvalId, allow }) => s.chat.answerRun(text(cardId), text(approvalId), allow === true),
  agentRunStop: (s, { cardId }) => s.chat.stopRun(text(cardId)),
  agentLaunchChain: (s, { steps, root, source }) => {
    if (!s.enabled) return { error: "Turn on General Agent Chat in Settings › Agent first." };
    return s.chat.launchChain(steps, text(root), text(source));
  },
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
  agentsPause: (s, { id, paused }) => s.agents.pause(text(id), paused === true),
  agentsMode: (s, { id, auto }) => s.agents.setMode(text(id), auto === true ? ON_ITS_OWN : ASK_EACH),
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
};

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
