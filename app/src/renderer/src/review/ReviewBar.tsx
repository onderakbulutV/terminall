import { useState } from "react";
import { Button } from "../components/Button";
import { Select } from "../components/Select";
import { askToConfirm } from "../dialogs/confirm";
import { fail, succeed, warn } from "../feedback/feedback";
import { useQuery } from "../sheets/useQuery";
import { openChat, useChats } from "../store/chats";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { destinationKey, destinationsFor, notesOf, pickDestination, reviewMessage, sendReview } from "./reviewNotes";
import { useReviewNotes } from "./useReviewNotes";

export function ReviewBar({ repo }: { repo: string }) {
  const all = useReviewNotes((s) => s.notes);
  const chosen = useReviewNotes((s) => s.sendTo[repo] ?? null);
  const sessions = useDashboard((s) => s.state?.sessions);
  const chats = useChats((s) => s.chats);
  const repos = useQuery("gitRepos", {});
  const [sending, setSending] = useState(false);

  const notes = notesOf(all, repo);
  if (!notes.length) return null;
  const row = repos.state === "ready" ? repos.value.repos.find((r) => r.id === repo) : undefined;
  const list = destinationsFor(row?.root ?? "", sessions ?? [], Object.values(chats));
  const target = pickDestination(list, chosen);
  const message = reviewMessage(row?.name ?? "this repository", notes);
  const count = notes.length === 1 ? "1 comment" : `${notes.length} comments`;
  const files = new Set(notes.map((n) => n.path)).size;

  const send = async () => {
    if (!target) return;
    setSending(true);
    const outcome = await sendReview(target, message, {
      typeInto: (id, text) => {
        const terminal = terminals.get(id);
        if (!terminal) return false;
        terminal.type(text);
        return true;
      },
      sendChat: (id, text) => window.terminall.chat.send(id, text),
    });
    setSending(false);
    if ("notNow" in outcome) { warn("Not sent yet", outcome.notNow); return; }
    if ("failed" in outcome) { fail(outcome.failed, "Couldn't send the comments"); return; }
    useReviewNotes.getState().clear(repo);
    if (target.kind === "terminal") useTabs.getState().select(target.id);
    else {
      const chat = useChats.getState().chats[target.id];
      if (chat) openChat(chat);
    }
    succeed(`Sent ${count}`, `to ${target.label}`);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      succeed(`Copied ${count}`, "Paste them where the agent works.");
    } catch (problem) {
      fail(problem, "Couldn't copy the comments");
    }
  };

  const discard = async () => {
    if (await askToConfirm({ title: `Discard ${count}?`, body: "They haven't been sent to the agent.", confirm: "Discard", danger: true })) {
      useReviewNotes.getState().clear(repo);
    }
  };

  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-bar px-4 py-2 font-sans">
      <span className="text-body font-semibold text-bright">{count}</span>
      <span className="text-body text-muted">{files === 1 ? "in 1 file" : `in ${files} files`}</span>
      <span className="flex-1" />
      {target ? (
        <>
          <Select aria-label="Send the comments to" className="w-72 max-w-full" value={destinationKey(target)}
            onChange={(e) => useReviewNotes.getState().choose(repo, e.target.value)}>
            {list.map((d) => (
              <option key={destinationKey(d)} value={destinationKey(d)}>{d.blocked ? `${d.label} (waiting for your answer)` : d.ready ? d.label : `${d.label} (working)`}</option>
            ))}
          </Select>
          <Button variant="primary" size="sm" disabled={sending} onClick={() => void send()}>
            {sending ? "Sending…" : "Send to agent"}
          </Button>
        </>
      ) : null}
      <Button variant="ghost" size="sm" onClick={() => void copy()}>Copy</Button>
      <Button variant="ghost" size="sm" onClick={() => void discard()}>Discard</Button>
      {!target && (
        <p className="basis-full text-body text-muted">
          No Claude Code or Codex session in terminALL works in this repository. Copy the comments, or open a session in it.
        </p>
      )}
    </div>
  );
}
