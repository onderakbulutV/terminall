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
import { useGrow } from "../ui";
import { Composer, composerSelect } from "../../../components/Composer";
import { InfoIcon } from "../../../components/icons";
import { requestField } from "../voiceFields";

/** The request field docked under the cards, centred: it grows with the request up to a cap, then scrolls inside.
 *  Enter is a new line, ⌘Enter (or the send button) drafts. Drafting only makes cards; each still waits for its approval. The field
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

  const submitKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing });
  const choices = projectChoices(projects.map((p) => ({ name: p.name, path: p.path })));

  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="mx-auto w-full max-w-3xl">
        <Composer
          boxRef={(el) => { box.current = el; requestField.box.current = el; }}
          value={text} onChange={(v) => useRequests.getState().setRequest(v)} onSubmit={() => void draft()} isSubmitKey={submitKey}
          label="Request for General Agent Chat" rows={2} dictating={dictating} busy={busy}
          canSubmit={Boolean(text.trim()) && !count.over} submitLabel={busy ? "Drafting…" : "Draft tasks"}
          placeholder={view.demo
            ? "Try a chain: In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends."
            : "Describe the work, e.g. add a command palette to docs-site and improve search in mobile-app"}
          tools={<>
            <select value="" aria-label="Insert a project into the request" title="Insert a project into the request (you can still edit it)"
              onChange={(e) => pickProject(e.target.value)} className={composerSelect}>
              <option value="">{projects.length ? "Add a project" : "No project known yet"}</option>
              {choices.map((p) => (
                <option key={p.path} value={p.path} title={p.sub}>{p.duplicate ? `${p.label} — ${p.path}` : p.label}</option>
              ))}
            </select>
            <button type="button" aria-expanded={privacy} aria-controls="agent-privacy" title="What drafting sends, and to whom"
              onClick={() => setPrivacy(!privacy)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-body text-muted hover:bg-row-hover hover:text-bright">
              {`${view.providerLabel}${view.model ? " · " + view.model : ""}`}<InfoIcon className="size-4" />
            </button>
          </>}
          status={text.length > max * 0.8 ? <span className={count.over ? "text-err" : ""}>{count.text}</span> : null}
          mic={<MicButton field={requestField} />} />
        <p id="agent-privacy" hidden={!privacy} className="mt-2 px-1 text-body text-muted">{privacyText(view.provider)}</p>
      </div>
    </div>
  );
}
