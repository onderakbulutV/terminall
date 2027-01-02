import { useRef } from "react";
import type { AgentMission } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { clearAfter } from "../requestRules";
import { ModelMenu } from "./ModelMenu";
import { Button, useGrow } from "../ui";
import { Composer } from "../../../components/Composer";
import { agentField } from "../voiceFields";
import { ModeChoice } from "./ModeChoice";
import { inform, warn } from "../../../feedback/feedback";

/** Talking to the agent: the window's message field (what it invites follows the agent's state) with its mode and,
 *  after a step that didn't go through, Try again on its left, and the supervisor's model on its right. Your message
 *  goes to this agent only; while its step runs in the background, into that step. */
export function AgentComposer({ agent: a }: { agent: AgentMission }) {
  const { view, reload } = useAgentContext();
  const text = useAgents((s) => s.messages[a.id] ?? "");
  const box = useRef<HTMLTextAreaElement | null>(null);
  const name = useRef(a.name);
  name.current = a.name;
  const field = agentField(a.id, () => name.current);
  useGrow(box, text);

  const send = async (withText: boolean) => {
    const id = a.id, sent = withText ? text.trim() : "";
    if (withText && !sent) { warn("Write your message first"); return; }
    const steering = a.steerable && withText;                  // the step works now: your words go into it
    const r = await call(steering ? "agentsSteer" : "agentsReply", { id, text: sent });
    if (warnIf(r)) return;
    const now = useAgents.getState().messages[id] ?? "";
    if (withText && clearAfter(sent, now)) useAgents.getState().setMessage(id, "");   // only if it still holds what was sent
    if (steering) inform("Sent to the step under way");
    await reload();
  };
  const placeholder = a.steerable ? "Tell the step under way what to change"
    : a.state === "waiting for you to approve the step" ? "Ask for changes to this step"
    : a.over ? "Give it more to do" : a.lanes && !a.canReply ? "Reply once its steps have ended" : `Message ${a.name}`;
  const open = a.canReply || a.steerable;

  return (
    <Composer
      boxRef={(el) => { box.current = el; field.box.current = el; }}
      value={text} onChange={(v) => useAgents.getState().setMessage(a.id, v)} voice={field}
      label="Message to the agent" placeholder={placeholder} maxLength={2000} disabled={!open}
      send={{ label: "Send", run: () => void send(true), can: open && Boolean(text.trim()) }}
      tools={<>
        {!a.over && <ModeChoice agent={a} />}
        {a.canReply && a.state === "needs you" && <Button quiet onClick={() => void send(false)}>Try again</Button>}
      </>}
      model={<ModelMenu provider={view.provider} model={view.model} about="What Ally plans the steps and reads their answers with." />} />
  );
}
