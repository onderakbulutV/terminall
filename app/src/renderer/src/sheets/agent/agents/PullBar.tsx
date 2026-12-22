import { useEffect, useRef, useState } from "react";
import type { AgentDeliveryDraft, AgentMission } from "@shared/agent";
import { Button } from "../../../components/Button";
import { Modal } from "../../../components/Modal";
import { succeed } from "../../../feedback/feedback";
import { call, failed, warnIf } from "../agentApi";
import { pullChips, watchLine, type ChipTone } from "./pullRow";

const TONE: Record<ChipTone, string> = {
  ok: "bg-ok/15 text-ok", warn: "bg-warn/15 text-warn", err: "bg-err/15 text-err", muted: "bg-row-hover text-muted",
};

/** Under an agent's header once its work can be delivered or was: Deliver, or its pull request with what GitHub
 *  says about it and the few things you can do (read it again, watch it, push a fix, take it out of draft, merge it). */
export function PullBar({ agent: a }: { agent: AgentMission }) {
  const [delivering, setDelivering] = useState(false);
  const p = a.pull;
  if (!p && !a.deliverable) return null;
  const act = async (kind: "agentsPullRefresh" | "agentsPullReady" | "agentsPullMerge" | "agentsPullPushFix" | "agentsPullFixConflicts"
    | "agentsPullRerun", done?: string) => {
    const r = await call(kind, { id: a.id });
    if (!warnIf(r) && done) succeed(done);
  };
  const watching = Boolean(p && p.watch > Date.now() / 1000);
  const watch = async () => {
    const r = await call("agentsPullWatch", { id: a.id, on: !watching });
    if (!warnIf(r)) succeed(watching ? "Stopped watching" : "Watching for a day", watching ? "" : "Failing checks and review comments go to the agent.");
  };
  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-4 py-1.5 text-body">
      {p && p.state !== "closed" ? (
        <>
          <a href={p.url} target="_blank" rel="noreferrer" className="shrink-0 cursor-pointer font-medium text-accent hover:underline"
            title={`${p.slug} · ${p.branch} into ${p.base}`}>Pull request #{p.number}</a>
          {pullChips(p).map((c) => (
            <span key={c.label} title={c.title} className={`shrink-0 rounded-full px-2 py-0.5 leading-none font-medium ${TONE[c.tone]}`}>{c.label}</span>
          ))}
          <span className="min-w-0 flex-1 truncate text-muted" title={p.problem}>{p.problem || watchLine(p, watching)}</span>
          {p.state === "open" && (
            <>
              <Button size="sm" variant="ghost" disabled={a.pullBusy} onClick={() => void act("agentsPullRefresh")}
                title="Read its checks, reviews and conflicts from GitHub now">Refresh</Button>
              {p.checks === "failing" && (
                <Button size="sm" variant="ghost" disabled={a.pullBusy} onClick={() => void act("agentsPullRerun", "Running the failed jobs again")}
                  title="Run the failed jobs of its failing checks again, for a check that fails now and then">Re-run failed</Button>
              )}
              {p.mergeable === "no" && !p.fixing && !p.fixReady && (
                <Button size="sm" disabled={a.pullBusy || !a.over} onClick={() => void act("agentsPullFixConflicts", "Sent the conflicts to the agent")}
                  title={a.over ? `The agent merges ${p.base} into its branch and resolves the conflicts; nothing is rewritten` : "Once the agent is done"}>Fix conflicts</Button>
              )}
              <Button size="sm" variant="ghost" aria-pressed={watching} disabled={a.pullBusy} onClick={() => void watch()}
                title={watching ? "Stop sending GitHub's news to the agent" : "For a day: failing checks and review comments from people who can write to the repository go to the agent, and its fixes are pushed (three at most)"}>
                {watching ? "Watching" : "Watch"}</Button>
              {p.fixReady && (
                <Button size="sm" variant="primary" disabled={a.pullBusy} onClick={() => void act("agentsPullPushFix", "Pushed the fix")}
                  title="Push the agent's new commits to its branch, after the same check as before; never with force">Push fix</Button>
              )}
              {p.draft && (
                <Button size="sm" disabled={a.pullBusy} onClick={() => void act("agentsPullReady", "Ready for review")}
                  title="Take it out of draft, so it can be reviewed and merged">Ready for review</Button>
              )}
              <Button size="sm" variant={p.fixReady ? "secondary" : "primary"} disabled={a.pullBusy || Boolean(a.pullMergeWhy)}
                onClick={() => void act("agentsPullMerge", `Merged #${p.number}`)}
                title={a.pullMergeWhy || `Rebase and merge it into ${p.base}, only while its branch is at the commit terminALL pushed`}>Merge</Button>
            </>
          )}
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-text">
            The work is on <span className="font-medium text-bright">{a.branch}</span>. Deliver it as a draft pull request when you're ready.
          </span>
          <Button size="sm" variant="primary" disabled={a.pullBusy} onClick={() => setDelivering(true)}
            title="See what would be pushed, then push the branch and open a draft pull request">Deliver…</Button>
        </>
      )}
      {delivering && <DeliverDialog id={a.id} onClose={() => setDelivering(false)} />}
    </div>
  );
}

/** What delivering would push and open, the pull request's title and description to edit, and what stops it. */
function DeliverDialog({ id, onClose }: { id: string; onClose(): void }) {
  const [draft, setDraft] = useState<AgentDeliveryDraft | null>(null);
  const [problem, setProblem] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void call("agentsPullDraft", { id }).then((r) => {
      if (!live) return;
      if (failed(r)) setProblem(r.error);
      else if ("draft" in r) {
        setDraft(r.draft);
        setTitle(r.draft.title);
        setBody(r.draft.body);
      }
    });
    return () => { live = false; };
  }, [id]);
  const deliver = async () => {
    setSending(true);
    const r = await call("agentsDeliver", { id, title, body });
    setSending(false);
    if (failed(r)) {
      setProblem(r.error);
      return;
    }
    if ("number" in r) succeed(`Opened draft #${r.number}`, r.notes[0]);
    onClose();
  };
  return (
    <Modal onClose={onClose} labelledBy="deliver-title" initialFocus={titleField} className="flex max-h-[80vh] w-[560px] flex-col p-5">
      <h2 id="deliver-title" className="text-title font-semibold text-bright">Deliver as a pull request</h2>
      {!draft && !problem && <p className="mt-3 text-body text-muted">Reading the branch…</p>}
      {draft && (
        <div className="mt-3 flex min-h-0 flex-col gap-3 overflow-y-auto text-body">
          <p className="text-text">
            terminALL pushes <span className="font-medium text-bright">{draft.branch}</span> from {draft.projectName} to {draft.slug}
            {" "}and opens a draft pull request into <span className="font-medium text-bright">{draft.base}</span>. Nothing is merged.
          </p>
          <ul className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2">
            {draft.commits.map((c) => (
              <li key={c.sha} className="flex gap-2"><span className="shrink-0 font-mono text-muted">{c.sha}</span><span className="text-text">{c.subject}</span></li>
            ))}
          </ul>
          <label className="flex flex-col gap-1">
            <span className="text-muted">Title</span>
            <input ref={titleField} value={title} onChange={(e) => setTitle(e.target.value)}
              className="h-8 rounded-lg border border-border bg-bar px-2.5 text-body text-bright outline-none focus:border-border-focus" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted">Description</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5}
              className="resize-y rounded-lg border border-border bg-bar px-2.5 py-1.5 text-body text-bright outline-none focus:border-border-focus" />
          </label>
          {draft.problems.length > 0 && (
            <div className="rounded-lg border border-err/40 px-3 py-2 text-err">
              <p className="font-medium">It can't be pushed:</p>
              <ul className="mt-1 list-disc pl-5">{draft.problems.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
          {draft.notes.map((n) => <p key={n} className="text-warn">{n}</p>)}
        </div>
      )}
      {problem && <p className="mt-3 text-body text-err">{problem}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!draft || sending || draft.problems.length > 0 || !title.trim()} onClick={() => void deliver()}>
          {sending ? "Pushing…" : "Push and open draft"}
        </Button>
      </div>
    </Modal>
  );
}
