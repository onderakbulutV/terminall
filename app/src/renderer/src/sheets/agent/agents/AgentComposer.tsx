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
    <div className={`rounded-lg border border-border bg-panel px-2 py-1.5 ${a.canReply ? "" : "opacity-60"}`}>
      <textarea ref={(el) => { box.current = el; field.box.current = el; }} rows={1} maxLength={2000} value={text} disabled={!a.canReply}
        aria-label="Message to the agent" placeholder={placeholder}
        onChange={(e) => useAgents.getState().setMessage(a.id, e.target.value)}
        onKeyDown={(e) => { if (isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); void send(true); } }}
        className={`w-full resize-none bg-transparent text-xs text-bright outline-none placeholder:text-faint ${dictating.className}`} style={dictating.style} />
      <div className="mt-1 flex items-center gap-2">
        {!a.over && <AutoSwitch agent={a} />}
        {a.canReply && a.state === "needs you" && <Button small onClick={() => void send(false)}>Try again</Button>}
        <span className="flex-1" />
        <span className="text-[10px] text-faint">⌘Enter</span>
        <MicButton field={field} />
        <Button small primary disabled={!a.canReply} onClick={() => void send(true)}>Send</Button>
      </div>
    </div>
  );
}
