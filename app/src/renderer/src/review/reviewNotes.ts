import type { ChatState } from "@shared/chat";
import type { DiffLine, DiffLineKind } from "@shared/changes";
import type { SessionRow, SessionStatus } from "@shared/dashboard";
import { isInside } from "@shared/workspaces";
import { chatTitle } from "../chat/chatTitle";

export type NoteSide = "new" | "old";

export interface ReviewNote {
  id: string;
  repo: string;
  path: string;
  side: NoteSide;
  line: number;
  code: string;
  text: string;
}

export function anchorOf(line: DiffLine): { side: NoteSide; line: number } | null {
  const commentable: DiffLineKind[] = ["add", "ctx", "del", "src"];
  if (!commentable.includes(line.kind)) return null;
  if (line.kind === "del") return line.old === null ? null : { side: "old", line: line.old };
  return line.new === null ? null : { side: "new", line: line.new };
}

export function codeOf(line: DiffLine): string {
  return line.kind === "add" || line.kind === "ctx" || line.kind === "del" ? line.text.slice(1) : line.text;
}

export function isOn(note: ReviewNote, repo: string, path: string, line: DiffLine): boolean {
  const at = anchorOf(line);
  // The diff is read again as the agent works, so the code must still match, not only the line number.
  return !!at && note.repo === repo && note.path === path && note.side === at.side && note.line === at.line
    && codeOf(line) === note.code;
}

export function movedNotes(notes: ReviewNote[], repo: string, path: string, lines: DiffLine[]): ReviewNote[] {
  return notes.filter((n) => n.repo === repo && n.path === path && !lines.some((l) => isOn(n, repo, path, l)));
}

export function notesOf(notes: ReviewNote[], repo: string): ReviewNote[] {
  return notes
    .filter((n) => n.repo === repo)
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || (a.side === b.side ? 0 : a.side === "old" ? -1 : 1));
}

export function reviewMessage(repoName: string, notes: ReviewNote[]): string {
  const ordered = [...notes].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const one = ordered.length === 1;
  const lines = [
    `I reviewed your changes in ${repoName} and left ${one ? "a comment" : `${ordered.length} comments`} on the diff. ` +
      `Please address ${one ? "it" : "each one"}, then tell me what you changed.`,
  ];
  ordered.forEach((n, i) => {
    const where = n.side === "old" ? `${n.path}, removed line ${n.line}` : `${n.path}, line ${n.line}`;
    lines.push("", `${i + 1}. ${where}: \`${n.code.trim() || " "}\``);
    for (const part of n.text.trim().split("\n")) lines.push(`   ${part}`);
  });
  return lines.join("\n");
}

export interface ReviewDestination {
  kind: "terminal" | "chat";
  id: string;
  agent: "claude" | "codex";
  label: string;
  ready: boolean;
  // Typing into a session that waits for an answer would answer its question.
  blocked?: string;
}

const READY: Record<SessionStatus, boolean> = { idle: true, "input?": false, working: false, closed: false };
const AGENT = { claude: "Claude Code", codex: "Codex" } as const;

export function destinationsFor(root: string, sessions: SessionRow[], chats: ChatState[]): ReviewDestination[] {
  const inRepo = (cwd: string) => !!root && !!cwd && isInside(cwd, root);
  const fromSessions: ReviewDestination[] = sessions
    // Sessions outside terminALL are left out: it never types into another app.
    .filter((s) => s.live && s.terminal && !s.background && inRepo(s.cwd))
    .map((s) => ({
      kind: "terminal", id: s.terminal as string, agent: s.agent, label: `${s.name} · ${AGENT[s.agent]}`, ready: READY[s.status],
      ...(s.status === "input?" ? { blocked: `${s.name} is waiting for your answer. Answer it first, then send the comments.` } : {}),
    }));
  const fromChats: ReviewDestination[] = chats
    .filter((c) => c.status !== "ended" && inRepo(c.cwd))
    .map((c) => ({ kind: "chat", id: c.id, agent: c.agent, label: `${chatTitle(c)} · ${AGENT[c.agent]} chat`, ready: c.status === "idle" }));
  const all = [...fromSessions, ...fromChats];
  const rank = (d: ReviewDestination) => (d.blocked ? 2 : d.ready ? 0 : 1);
  return all.map((d, i) => [d, i] as const).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([d]) => d);
}

export const destinationKey = (d: ReviewDestination): string => `${d.kind}:${d.id}`;

export function pickDestination(list: ReviewDestination[], chosen: string | null): ReviewDestination | null {
  return list.find((d) => destinationKey(d) === chosen) ?? list[0] ?? null;
}

export interface ReviewHands {
  typeInto(terminal: string, text: string): boolean;
  sendChat(chat: string, text: string): Promise<void>;
}

export type SendOutcome = { sent: true } | { notNow: string } | { failed: unknown };

export async function sendReview(to: ReviewDestination, message: string, hands: ReviewHands): Promise<SendOutcome> {
  if (to.blocked) return { notNow: to.blocked };
  if (to.kind === "terminal") return hands.typeInto(to.id, message) ? { sent: true } : { failed: "That terminal was closed." };
  try {
    await hands.sendChat(to.id, message);
    return { sent: true };
  } catch (problem) {
    return { failed: problem };
  }
}
