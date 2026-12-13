import { useEffect, useRef, useState } from "react";
import { useDashboard } from "../../../store/dashboard";
import { notify } from "../../../store/toasts";
import { insertText } from "../../../voice/insertText";
import { MicButton } from "../../../voice/MicButton";
import { useDictating } from "../../../voice/useDictating";
import { call, failed } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { counter, isSubmitKey, privacyText, projectChoices, requestProblem } from "../requestRules";
import { useRequests } from "../requestsStore";
import { INPUT, useGrow } from "../ui";
import { requestField } from "../voiceFields";

/** The request field docked under the cards: it grows with the request up to a cap, then scrolls inside. Enter is a
 *  new line, ⌘Enter (or Draft tasks) drafts. Drafting only makes cards; each still waits for its approval. The field
 *  keeps the request until the chat says how drafting went (useDraftSettlement). */
export function RequestComposer() {
  const { view, reload } = useAgentContext();
  const text = useRequests((s) => s.request);
  const pending = useRequests((s) => s.pending);
  const [privacy, setPrivacy] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const projects = useDashboard((s) => s.state?.projects ?? []);
  const dictating = useDictating(requestField);
  useGrow(box, text);
  useEffect(() => box.current?.focus(), []);
  const max = view.maxRequest || 4000;
  const count = counter(text, max);
  const busy = view.drafting || Boolean(pending);

  const draft = async () => {
    if (busy) return;
    const sent = text.trim();
    const problem = requestProblem(sent, max);
    if (problem) { notify(problem, "warning", sent ? 6 : 2); return; }
    const store = useRequests.getState();
    const mine = { id: null as string | null, text: sent, since: Date.now() };
    store.setPending(mine);
    const r = await call("agentDraft", { request: sent });
    if (failed(r) || !("id" in r)) {                 // it never started: the request stays to be fixed
      if (useRequests.getState().pending === mine) store.setPending(null);
      notify(failed(r) ? r.error : "The request couldn't be handed over — try again.", "warning", 5);
      return;
    }
    if (useRequests.getState().pending === mine) store.setPending({ ...mine, id: r.id });
    await reload();
  };
  const pickProject = (path: string) => {
    const choice = projectChoices(projects.map((p) => ({ name: p.name, path: p.path }))).find((p) => p.path === path);
    const area = box.current;
    if (!choice || !area) return;
    const r = insertText(text, area.selectionStart, area.selectionEnd, choice.reference);
    useRequests.getState().setRequest(r.value);
    requestAnimationFrame(() => { area.focus(); area.setSelectionRange(r.cursor, r.cursor); });
  };

  return (
    <div className={`shrink-0 border-t border-border px-4 py-2 ${busy ? "opacity-90" : ""}`}>
      <textarea
        ref={(el) => { box.current = el; requestField.box.current = el; }}
        rows={1} value={text} spellCheck aria-label="Request for General Agent Chat" aria-describedby="agent-privacy"
        placeholder={view.demo
          ? "Try a chain: In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends."
          : "Describe the work, e.g. add a command palette to docs-site and improve search in mobile-app"}
        onChange={(e) => useRequests.getState().setRequest(e.target.value)}
        onKeyDown={(e) => { if (isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); void draft(); } }}
        className={`${INPUT} w-full resize-none py-1.5 ${dictating.className}`} style={dictating.style} />
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
        <button type="button" aria-expanded={privacy} aria-controls="agent-privacy" title="What drafting sends, and to whom"
          onClick={() => setPrivacy(!privacy)} className="cursor-pointer rounded-md border border-border px-2 py-0.5 text-muted hover:text-bright">
          {`${view.providerLabel}${view.model ? " · " + view.model : ""} ⓘ`}
        </button>
        <select value="" aria-label="Insert a project into the request" title="Insert a project into the request (you can still edit it)"
          onChange={(e) => pickProject(e.target.value)} className={`${INPUT} cursor-pointer py-0.5`}>
          <option value="">{projects.length ? "Project…" : "No project known yet — open a session in one first"}</option>
          {projectChoices(projects.map((p) => ({ name: p.name, path: p.path }))).map((p) => (
            <option key={p.path} value={p.path} title={p.sub}>{p.duplicate ? `${p.label} — ${p.path}` : p.label}</option>
          ))}
        </select>
        <span className="text-faint">Enter: new line · ⌘Enter: draft</span>
        <span className="flex-1" />
        <span className={count.over ? "text-err" : "text-faint"}>{count.text}</span>
        <MicButton field={requestField} />
        <button type="button" disabled={busy} onClick={() => void draft()}
          className="cursor-pointer rounded-md border border-accent/50 bg-accent/15 px-3 py-1 text-xs text-bright hover:border-accent disabled:cursor-default disabled:opacity-60">
          {busy ? "Drafting…" : "Draft tasks"}
        </button>
      </div>
      <p id="agent-privacy" hidden={!privacy} className="mt-1.5 text-[11px] text-muted">{privacyText(view.provider)}</p>
    </div>
  );
}
