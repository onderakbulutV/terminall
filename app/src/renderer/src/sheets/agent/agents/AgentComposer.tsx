import { useRef } from "react";
import type { AgentMission } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { MicButton } from "../../../voice/MicButton";
import { useDictating } from "../../../voice/useDictating";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { clearAfter, isSubmitKey } from "../requestRules";
import { Button, useGrow } from "../ui";
import { Composer } from "../../../components/Composer";
import { agentField } from "../voiceFields";
import { AutoSwitch } from "./AutoSwitch";

/** Talking to the agent: the field (what it invites follows the agent's state), auto mode under it, Try again after a
 *  step that didn't go through, the microphone and Send (⌘Enter). Your message goes to this agent only. */
export function AgentComposer({ agent: a }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const text = useAgents((s) => s.messages[a.id] ?? "");
  const box = useRef<HTMLTextAreaElement | null>(null);
  const name = useRef(a.name);
  name.current = a.name;
  const field = agentField(a.id, () => name.current);
  const dictating = useDictating(field);
  useGrow(box, text);

  const send = async (withText: boolean) => {
    const id = a.id, sent = withText ? text.trim() : "";
    if (withText && !sent) { notify("Write your message first", "warning", 3); return; }
    const r = await call("agentsReply", { id, text: sent });
    if (warnIf(r)) return;
    const now = useAgents.getState().messages[id] ?? "";
    if (withText && clearAfter(sent, now)) useAgents.getState().setMessage(id, "");   // only if it still holds what was sent
    await reload();
  };
  const placeholder = a.state === "waiting for you to approve the step" ? "Not what you want? Say what to change, and it writes the step again."
    : a.over ? "Give it more to do, and it carries on." : `Message ${a.name}`;

  return (
    <Composer
      boxRef={(el) => { box.current = el; field.box.current = el; }}
      value={text} onChange={(v) => useAgents.getState().setMessage(a.id, v)} onSubmit={() => void send(true)}
      isSubmitKey={(e) => isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })}
      label="Message to the agent" placeholder={placeholder} maxLength={2000} disabled={!a.canReply} dictating={dictating}
      canSubmit={a.canReply && Boolean(text.trim())} submitLabel="Send"
      tools={<>
        {!a.over && <AutoSwitch agent={a} />}
        {a.canReply && a.state === "needs you" && <Button small onClick={() => void send(false)}>Try again</Button>}
      </>}
      mic={<MicButton field={field} />} />
  );
}
