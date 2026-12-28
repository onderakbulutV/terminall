// Routing: which projects the open sessions work in, and which session a card goes to. Several projects or
// sessions, or none, leave the choice to the user; a chosen session is never swapped for another.
import { AGENTS, isAgentId, isPackaged } from "@shared/agents";
import { basename } from "node:path";
import { notInstalled } from "@shared/agentInstalls";
import type { Activity } from "../claude/session";
import type { Turn } from "../claude/transcript";
import {
  agentLabel, backgroundTarget, check, DELIVERED, identity, IN_FLIGHT, NEEDS_INPUT, sameTarget, WAITING,
  type Card, type Project, type Target,
} from "./drafts";
import { byText, fold } from "./text";

/** What routing and sending read of a session (the dashboard's Session has all of it). */
export interface SessionLike {
  sid: string;
  name: string;
  agent: string;
  pid: number | null;
  tty: string;               // the terminal it runs in ("" or "-" when unknown)
  cwd: string;
  live: boolean;
  main: { turns: readonly Turn[] } | null;    // its main record; null while its history isn't linked
  activity(now: number): Activity;
}

/** Where projects come from: the sessions (closed ones too), and the folders open terminals and recent
 *  repositories are in. */
export interface ProjectSource {
  sessions: readonly SessionLike[];
  folders: readonly string[];
  folderExists(path: string): boolean;
  gitRoot(path: string): string | null;
  /** Whether `tty` is one of terminALL's own terminals (it types into no other app's). */
  runsHere(tty: string): boolean;
}

/** An open Claude Code or Codex session in a known terminal, terminALL's own or another app's. */
export const eligible = (s: SessionLike): boolean =>
  s.live && (s.agent === "claude" || s.agent === "codex") && s.tty !== "" && s.tty !== "-";

const trimSlash = (path: string): string => path.replace(/\/+$/, "");

/** The repositories the open sessions and terminals work in, with the sessions that can take a task.
 *  background: the agents that can run without a window (offered in every project). */
/** Claude Code's own scratch folders (/tmp/claude-501/…, or under the system's temporary folder): what runs there
 *  is Claude Code's, not a project of yours. */
export const isAgentScratch = (folder: string): boolean => /(?:^|\/)(?:tmp|T)\/claude-\d+(?:\/|$)/.test(folder);

export function projects(source: ProjectSource, background: readonly string[] = []): Project[] {
  const roots = new Map<string, Project>();
  const project = (folder: string): Project | null => {
    if (!folder || isAgentScratch(folder) || !source.folderExists(folder)) return null;     // a folder that no longer exists isn't a project
    const root = source.gitRoot(folder) || trimSlash(folder);
    if (!roots.has(root)) roots.set(root, { name: basename(root) || root, root, sessions: [], elsewhere: [], nearby: [], background: [] });
    return roots.get(root)!;
  };
  for (const s of source.sessions) {          // closed ones too: their projects are known, just not sendable
    const p = project(s.cwd);
    if (p && eligible(s)) {
      (source.runsHere(s.tty) ? p.sessions : p.elsewhere).push({ sid: s.sid, name: s.name, agent: s.agent, pid: s.pid, tty: s.tty, root: p.root, linked: s.main !== null });
    }
  }
  for (const folder of source.folders) project(folder);
  // a session started in a parent folder (~/code, say) can work on a project below it: offered, never chosen
  const every = [...roots.values()].flatMap((p) => p.sessions);
  for (const p of roots.values()) {
    p.nearby = every.filter((t) => t.root !== p.root && p.root.startsWith(trimSlash(t.root) + "/"));
    p.background = background.map((agent) => backgroundTarget(agent, p.root));
  }
  return [...roots.values()].sort((a, b) => byText(fold(a.name), fold(b.name)));
}

const nameKey = (name: string): string => [...fold(name)].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).join("");

/** Finds the card's project and session. Several of either, or none, leave a choice to the user. */
export function route(card: Card, known: readonly Project[], now: number): void {
  const matches = card.project ? known.filter((p) => nameKey(p.name) === nameKey(card.project)) : [];
  if (matches.length !== 1) {
    card.root = "";
    card.target = null;
    card.choices = [];
    card.targetLost = "";
    card.projects = [...(matches.length ? matches : known)];
    const what = matches.length ? "Several projects are" : "No open project is";
    card.setState(NEEDS_INPUT, `${what} called “${card.project || "?"}” — choose one.`, now);
    return;
  }
  place(card, matches[0], now);
}

/** Whether a session can take the card: of the agent it names, if it does, and, for an agent's step, the slot's
 *  own session or none of the other slots' (placing, refreshing and choosing all ask this). */
export const fits = (card: Card, t: Target): boolean =>
  (!card.agent || t.agent === card.agent) && (!card.only.length || card.only.includes(t.sid)) && !card.avoid.includes(t.sid);

/** The sessions in a project that can take the card: of the agent the request named, if it did. */
export const sessionsFor = (card: Card, p: Project): Target[] => p.sessions.filter((t) => fits(card, t));

/** The background runs the card can go to: of the agent it named, else Claude Code first. */
export const backgroundFor = (card: Card, p: Project): Target[] => p.background.filter((t) => fits(card, t));

const elsewhereFor = (card: Card, p: Project): Target[] => p.elsewhere.filter((t) => fits(card, t));

const nearbyFor = (card: Card, p: Project): Target[] => p.nearby.filter((t) => fits(card, t));

/** What routing picks by itself: the project's only session open in terminALL, or, with none open, a background run
 *  (nothing is started before the card is approved). Several open sessions are the user's choice. */
export function defaultTarget(card: Card, p: Project): Target | null {
  const own = sessionsFor(card, p);
  if (own.length === 1) return own[0];
  if (!own.length) return backgroundFor(card, p)[0] ?? null;
  return null;
}

/** Sends the card to a background run of its project when it has one (an agent in auto mode: auto mode answers what
 *  a background run asks, not what a session's window asks). Returns whether it did. */
export function toBackground(card: Card, p: Project, now: number): boolean {
  const run = backgroundFor(card, p)[0];
  if (!run) return false;
  card.target = run;
  card.state = NEEDS_INPUT;
  check(card, now);
  return true;
}

/** Puts the card in a project, with its session when routing can choose one, else what to choose. */
export function place(card: Card, p: Project, now: number): void {
  card.project = p.name;
  card.root = p.root;
  card.projects = [];
  const own = sessionsFor(card, p);
  const runs = backgroundFor(card, p);
  const nearby = nearbyFor(card, p);
  const elsewhere = elsewhereFor(card, p);
  card.choices = !own.length && nearby.length ? [...nearby, ...runs] : [...own, ...runs];
  card.target = defaultTarget(card, p);
  card.targetLost = "";
  card.approved = "";
  const who = agentLabel(card.agent, "Claude Code or Codex");
  if (card.target) {
    card.state = NEEDS_INPUT;
    check(card, now);
  } else if (!own.length && nearby.length) {
    card.choices = nearby;
    card.setState(NEEDS_INPUT, `No ${who} session is open in ${p.name} itself. `
      + `${nearby.length === 1 ? "A session" : "Sessions"} working in a folder above it can take it — choose one if it `
      + "should do this.", now);
  } else if (!own.length && elsewhere.length) {
    card.setState(NEEDS_INPUT, outsideNote(elsewhere), now);
  } else if (!own.length && isAgentId(card.agent) && !isPackaged(card.agent)) {
    const name = AGENTS[card.agent].name;
    card.setState(NEEDS_INPUT, `${name} isn't installed. Install it, sign in once in Settings › Providers, then retry.`, now);
  } else if (!own.length && isPackaged(card.agent) && !p.background.some((t) => t.agent === card.agent)) {
    card.setState(NEEDS_INPUT, notInstalled(card.agent), now);
  } else if (!own.length) {
    card.setState(NEEDS_INPUT, `No ${who} session is open in ${p.name}. Open one `
      + `(/create claude-session ${p.root}, or start codex there), then choose it.`, now);
  } else {
    card.setState(NEEDS_INPUT, `${own.length} ${who} sessions are open in ${p.name} — choose one.`, now);
  }
}

/** What to do when the only sessions that could take a card run in another app's terminal. */
function outsideNote(elsewhere: readonly Target[]): string {
  const [who, it] = elsewhere.length === 1 ? [`${elsewhere[0].name} runs`, "it"] : [`${elsewhere.length} sessions run`, "one"];
  return `${who} outside terminALL. Right-click ${it} in the sidebar and choose Continue in terminALL.`;
}

/** Why a chosen session that is no longer among the open ones can't take the card. */
function lostReason(card: Card, t: Target, open: readonly Target[], p: Project | null): string {
  if (p?.elsewhere.some((x) => x.sid === t.sid)) return outsideNote([t]);
  if (open.some((x) => x.sid === t.sid)) {
    return `${t.name} is no longer the session this card was set to (it restarted, or moved to another folder) — `
      + "choose a session.";
  }
  if (!p) return `${t.name} is no longer open in ${card.project || "this project"} — choose a session.`;
  return `${t.name} has closed — choose another session.`;
}

/** Rebuilds a card's session list from the open sessions (one opened or closed; none when its project is gone)
 *  and checks that its chosen session is still the same one. A chosen session is never swapped for another: one
 *  that closed or changed stays on the card, marked unavailable, until the user picks a session. A card that
 *  never had one gets its project's only session, as routing would have chosen. */
export function refreshChoices(card: Card, known: readonly Project[], now: number): void {
  if (IN_FLIGHT.includes(card.state) || card.state === DELIVERED) return;
  const p = card.root ? known.find((x) => x.root === card.root) ?? null : null;
  const sessions = p ? sessionsFor(card, p) : [];
  const nearby = p ? nearbyFor(card, p) : [];
  const runs = p ? backgroundFor(card, p) : [];
  card.choices = [...(sessions.length ? sessions : nearby), ...runs];
  const own = [...sessions, ...runs];        // a background run is the project's own, like an open session
  const t = card.target;
  if (!t) {
    if (p && (card.state === NEEDS_INPUT || card.state === WAITING) && defaultTarget(card, p)) place(card, p, now);
    return;
  }
  const typed = Boolean(card.sentText);      // its delivery or retry is about this session: shown, never re-checked
  const open = [...own, ...nearby];
  const same = open.find((x) => identity(x) === identity(t));
  if (same) {
    if (!card.choices.some((x) => sameTarget(x, same))) card.choices = [...card.choices, same];   // a session above the project stays
    const wasLost = card.targetLost;
    card.target = same;                      // its name or history link may have changed meanwhile
    card.targetLost = "";
    if (wasLost && !typed) check(card, now);
    return;
  }
  if (card.targetLost) return;
  card.targetLost = lostReason(card, t, open, p);
  if (!typed) {
    card.approved = "";
    check(card, now);
  }
}
