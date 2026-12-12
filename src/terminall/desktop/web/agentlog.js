// Agents, without the page: a new agent's draft from what you write, the checks before it starts, its
// messages as a conversation, and which cards are agents' steps. Python checks everything again and runs the
// agents; this only shapes and words. Tested by tests/js/agentlog.test.mjs.

export const WORKERS = [["claude", "Claude Code"], ["codex", "Codex"]];
const WORKER_NAMES = Object.fromEntries(WORKERS);

/** The first thing a new agent still needs before it can start, said for the user, or "" (Python checks it
 *  again). kind: the chosen kind ({label, slots, oneProject}), whose sub-agents decide the workers. */
export function formProblem(p, kind = null) {
  if (!p.name) return "Give the agent a name.";
  if (!p.goal) return kind && kind.slots.length ? "Write what you want done." : "Write what the agent should do.";
  if (!p.criteria.length) return "Add at least one check under Done when.";
  if (!p.projects.length) return "Choose the project it works in.";
  if (kind && kind.oneProject && p.projects.length !== 1) return `A ${kind.label.toLowerCase()} works in one project — choose only one.`;
  if (!(kind && kind.slots.length) && !p.agents.length) return "Choose Claude Code, Codex or both.";
  if (p.rounds < 1 || p.rounds > 30) return "Steps go from 1 to 30.";
  return "";
}

/** The cards of the chat (requests and chains) and the cards that are agents' steps, apart. */
export function splitCards(cards) {
  return { chat: cards.filter((c) => !c.owner), steps: cards.filter((c) => c.owner) };
}

/** How many agents need you now (a step to approve, a question, a step that didn't go through). */
export function waitingCount(agents, cards = []) {
  return (agents || []).filter((a) => needsYou(a, cards)).length;
}

const ASKING = "waiting for your answer";            // a card's background run asks to run a command or change a file

// ------------------------------------------------------------------ an agent's step: yours to decide, or under way
// A step waits for you while it is to approve, has no session, was blocked, failed or may not have arrived, and
// while its background run asks to be allowed something. Once it is on its way it is no longer yours: the dock
// shows one line about it instead of the whole card, until the agent has read its answer.
const DECIDE = new Set(["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", ASKING]);

/** Where an agent's current step goes in the dock: "decide" while it waits for you, "working" while it is on
 *  its way or with its session, "" when there is no step. `auto`: the agent is in auto mode and goes on by
 *  itself (autoGoesOn), so a step to approve or a run's request is about to be taken care of, not yours. */
export function dockMode(card, auto = false) {
  if (!card) return "";
  if (auto && (card.state === "awaiting approval" || (card.state === ASKING && card.running))) return "working";
  return DECIDE.has(card.state) || card.approvable || card.retry ? "decide" : "working";
}

/** Whether an agent in auto mode is going on by itself now: not paused or over, and not stopped for you (a
 *  step it may not approve itself, a question, a step that didn't go through, or a request of its run that the
 *  safety check left for you). */
export function autoGoesOn(a) {
  return a.mode === "auto" && !a.paused && !a.over && !(a.held || []).length
    && !["waiting for you to approve the step", "needs you"].includes(a.state);
}

/** What the dock says over a request auto mode left for you, or "" when there is none. */
export function heldLine(a) {
  const held = a.held || [];
  if (!held.length) return "";
  const why = [...new Set(held.map((h) => h.why))].join("; ");
  return `Auto mode didn't allow this because ${why}. Allow or deny it yourself.`;
}

/** The dock's line about a step under way: {text, doing, tone}. `slotLabel` names the sub-agent that has it.
 *  The tone is "ask" while its session asks something in its window (answer it there, or with q). */
export function activityFor(card, slotLabel = "") {
  const t = card.target;
  const worker = !t ? "its session" : card.background ? `${t.provider} in the background` : t.label;
  const who = slotLabel ? `${slotLabel} · ${worker}` : worker;
  const p = card.progress || {};
  const after = card.state === "delivered" ? {                 // what its session does with the step
    "input?": [`${who} is asking something in its window: answer it there, or with q on the dashboard.`, "ask"],
    closed: [`${who} has closed before the agent read its answer.`, "ask"],
    idle: [`${who} has answered. The agent is reading it.`, ""],
  }[p.status] : null;
  if (after) return { text: after[0], doing: "", tone: after[1] };
  const text = card.stopping ? `Stopping ${who}…`
    : { "awaiting approval": `Auto mode is approving the step for ${who}…`,
        [ASKING]: `Auto mode is allowing what ${who} asks…`,
        sending: `Sending the step to ${who}…`, staged: `Typed into ${who}, submitting it…`,
        submitted: `Submitted to ${who}, checking that it arrived…` }[card.state] || `${who} is working on it`;
  return { text, doing: p.doing || "", tone: "" };
}

/** Whether an agent waits for you now: a step to approve, a question, or its step waiting for you (its
 *  background run asking to be allowed something, say). A paused or finished one doesn't. */
export function needsYou(a, cards = []) {
  if (a.paused || a.over) return false;
  if (["needs you", "waiting for you to approve the step"].includes(a.state)) return true;
  return dockMode(stepOf(a, cards), autoGoesOn(a)) === "decide";
}

/** The card of an agent's current step, or null. */
export function stepOf(a, cards = []) {
  return a.card ? (cards || []).find((c) => c.id === a.card) || null : null;
}

/** A row of the agents list: its name, the dot's tone, a short state and the line under the name. */
export function navRow(a, cards = []) {
  const s = statusLabel(a);
  const need = needsYou(a, cards);
  const card = stepOf(a, cards);
  const label = !need ? s.label
    : card && card.state === ASKING ? "Asks you"
    : a.state === "waiting for you to approve the step" ? "To approve"
    : a.state === "needs you" ? s.label : "Check the step";
  return { name: a.name, tone: need ? "attention" : s.tone, label, need, line: a.note || a.goal || "" };
}

/** What the Agents tab shows: "new" (a new agent), "types" (agent types) or an agent's id. A choice that still
 *  exists is kept, whatever changed; otherwise the first agent that needs you, else the first agent, else "new".
 *  `pending` is an agent just started, kept before the list has it. */
export function pickSelected(current, agents, cards = [], pending = "") {
  const list = agents || [];
  if (current === "new" || current === "types") return current;
  if (current && (current === pending || list.some((a) => a.id === current))) return current;
  const waiting = list.find((a) => needsYou(a, cards));
  return waiting ? waiting.id : list.length ? list[0].id : "new";
}

/** How the description `pending` ({id}) was turned into a form, once Python has finished it: the result, or
 *  null while it is still being filled in (or before it was handed over). Matched by its id, never by
 *  "the latest one". */
export function describeSettlement(pending, described) {
  if (!pending || !pending.id) return null;
  const r = (described || {})[pending.id];
  return r && r.done ? r : null;
}

/** An agent's sub-agents in one line: "Planner (Codex): terminall-7 · Developer 1 (Claude Code): not used yet". */
export function slotsLine(slots) {
  return (slots || []).map((s) => `${s.label} (${WORKER_NAMES[s.worker] || s.worker}): ${s.session || "not used yet"}`).join(" · ");
}

// ------------------------------------------------------------------ a new agent, from what you write
const FILLER = new Set(["the", "a", "an", "to", "in", "of", "for", "on", "please", "i", "we", "want", "would", "like",
  "should", "that", "with", "and", "it", "its", "so", "can", "you", "my", "our", "have", "make", "let", "lets", "let's",
  "got", "get", "gets", "once", "after", "before", "when", "is", "are", "be"]);

/** A short name from what you wrote: its first few words that say something ("Mobile app retries request"). */
export function nameFrom(text) {
  const first = String(text || "").split(/[.!?\n]/)[0].replace(/^\s*in\s+[\w.-]+\s*,\s*/i, "");   // "In mobile-app, …"
  const words = first.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || [];
  const kept = words.filter((w) => !FILLER.has(w.toLowerCase())).slice(0, 4);
  const name = kept.join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : "";
}

/** The branch Python gives an agent whose developers work on one branch (missions.new_mission). */
export function branchFor(name) {
  const slug = (String(name || "").toLowerCase().match(/[a-z0-9]+/g) || []).join("-").slice(0, 40);
  return "feature/" + (slug || "feature");
}

/** The open project your text names, when it names exactly one (its root), else "". */
export function projectIn(text, projects) {
  const low = String(text || "").toLowerCase();
  const named = (projects || []).filter((p) => {
    const n = p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\w-])${n}($|[^\\w-])`).test(low);
  });
  return named.length === 1 ? named[0].root : "";
}

/** A new agent's draft after the supervisor read your text (result.form): what you set yourself stays (a name
 *  you typed, a project you chose); a kind with its own success criteria keeps them and gets the new ones
 *  added; constraints are added; the workers come from it only for an agent without sub-agents. The text you
 *  wrote stays the goal of a kind with sub-agents (it is the feature request). */
export function mergeDescribed(draft, kind, form) {
  const out = { ...draft };
  if (!draft.nameTouched && form.name) out.name = form.name;
  if (!(kind.slots || []).length && form.goal) out.goal = form.goal;
  const base = (kind.slots || []).length ? draft.criteria : [];
  out.criteria = [...base, ...(form.criteria || []).filter((c) => !base.some((b) => b.toLowerCase() === c.toLowerCase()))];
  if (!out.criteria.length) out.criteria = [...draft.criteria];
  out.constraints = [...draft.constraints, ...(form.constraints || []).filter((c) => !draft.constraints.includes(c))];
  if (!draft.projectTouched && (form.projects || []).length === 1) out.project = form.projects[0];
  if (!(kind.slots || []).length && (form.agents || []).length) out.agents = [...form.agents];
  if (form.rounds && !draft.roundsTouched) out.rounds = form.rounds;
  return out;
}

/** What agents_create gets from a draft. The mode is only ever what you chose ("ask" unless you switched it). */
export function draftPayload(d, kind) {
  const slotted = (kind.slots || []).length > 0;
  return {
    kind: kind.id, name: String(d.name || "").trim() || nameFrom(d.text), goal: slotted ? String(d.text || "").trim() : String(d.goal || d.text || "").trim(),
    criteria: d.criteria.map((c) => c.trim()).filter(Boolean), constraints: d.constraints.map((c) => c.trim()).filter(Boolean),
    projects: d.project ? [d.project] : [], agents: slotted ? [] : [...d.agents], mode: d.ask ? "ask" : "auto",
    rounds: Number.parseInt(d.rounds, 10) || kind.rounds, instructions: String(d.instructions || "").trim(),
  };
}

// ------------------------------------------------------------------ the conversation
/** One message as a chat bubble: {side: "agent" | "worker" | "you" | "system", who, title, lines, tone}.
 *  agentName names the supervisor; labels: its sub-agents' names by id. Every word comes from the message. */
export function bubbleFor(m, agentName, labels = {}) {
  const b = m.body || {};
  const worker = (s, fallback) => (labels[s] ? `${labels[s]} · ${fallback}` : fallback);
  if (m.type === "brief") {
    return { side: "agent", who: agentName, tone: "", title: `To ${worker(b.slot, b.worker || b.project)}: ${b.goal || ""}`,
             lines: [...(b.changes || []), ...(b.acceptance || []).map((a) => "Done when: " + a)], detail: false };
  }
  if (m.type === "report") {
    const status = b.status === "unknown" ? "no readable report" : b.status;
    return { side: "worker", who: worker(b.slot, b.worker || "Worker"), tone: b.status === "done" ? "good" : b.status === "partial" ? "" : "warn",
             title: `${status[0].toUpperCase()}${status.slice(1)}: ${b.summary || b.problem || ""}`,
             lines: [...(b.changes || []).map((c) => "Changed: " + c), ...(b.checks || []).map((c) => "Checked: " + c),
                     ...(b.questions || []).map((q) => "Asks: " + q)], detail: false };
  }
  if (m.type === "decision") {
    const head = { send: "Next step", done: "Done", ask: "Question for you", fail: "Gave up" }[b.action] || b.action;
    const text = b.action === "ask" ? b.question : b.action === "send" ? b.assessment : (b.summary || b.assessment);
    // a "next step" decision says what the step itself says next: shown only with every message
    return { side: "agent", who: agentName, tone: b.action === "done" ? "good" : b.action === "send" ? "" : "warn",
             title: `${head}${text ? ": " + text : ""}`, lines: [], detail: b.action === "send" };
  }
  if (m.from === "you") return { side: "you", who: "You", tone: "", title: b.text || "", lines: [], detail: false };
  const text = b.text || "";
  const warn = /refused|didn't get an answer|no usable answer|has closed/.test(text);   // a rewrite you asked for isn't one
  const held = /^Auto mode left this for you/.test(text);   // the safety check stopped it: yours to answer
  const auto = /^Auto mode /.test(text);              // what auto mode allowed, and when it changed: always shown
  return { side: "system", who: "terminALL", tone: warn || held ? "warn" : auto ? "auto" : "", title: text, lines: [],
           detail: !warn && !auto };
}

/** The divider that starts round `m.round` when the conversation's last round was `last`, or "" for none. */
export function roundBreak(last, m) {
  return m.round > 0 && m.round !== last ? `Round ${m.round}` : "";
}

/** The messages to add to a conversation already showing `shown` (their keys), in order. */
export function newMessages(messages, shown) {
  return (messages || []).filter((m) => !shown.has(m.key));
}

// ------------------------------------------------------------------ agent types
/** An agent type as the page uses it, from Python's view of it (types.py). */
export function typeView(t, maxInstructions = 6000) {
  const slots = (t.sub_agents || []).map((s) => ({ id: s.id, label: s.label, worker: s.worker, instructions: s.instructions,
                                                   readOnly: s.read_only, keepsPlan: s.keeps_plan }));
  return { id: t.id, label: t.name, about: t.description, prompt: t.instructions, slots, criteria: [...(t.checks || [])],
           rounds: t.max_steps, oneProject: t.one_project, oneBranch: t.one_branch, builtin: t.builtin,
           sessions: t.sessions || {}, maxPrompt: maxInstructions };
}

/** How many sessions an agent type needs at most: "1 Codex and 2 Claude Code sessions", or "" for none. */
export function sessionsLine(sessions) {
  const parts = Object.entries(sessions || {}).map(([w, n]) => `${n} ${WORKER_NAMES[w] || w}`);
  if (!parts.length) return "";
  const total = Object.values(sessions).reduce((a, b) => a + b, 0);
  return parts.join(" and ") + ` session${total === 1 ? "" : "s"}`;
}

/** What agent_type_save gets from the type editor. A copy of a built-in type gets no id (it becomes yours). */
export function typePayload(e) {
  return { id: e.id || "", name: String(e.name || "").trim(), description: String(e.description || "").trim(),
           instructions: String(e.instructions || "").trim(),
           sub_agents: (e.subs || []).map((s) => ({ label: String(s.label || "").trim(), worker: s.worker,
             instructions: String(s.instructions || "").trim(), read_only: Boolean(s.readOnly), keeps_plan: Boolean(s.keepsPlan) })),
           checks: (e.checks || []).map((c) => c.trim()).filter(Boolean), max_steps: Number.parseInt(e.steps, 10) || 6,
           one_project: Boolean(e.oneProject), one_branch: Boolean(e.oneBranch) };
}

/** The type editor's fields for a type (a copy when `copy`: no id, "… (copy)", never built in). */
export function typeEditing(t, copy = false) {
  return { id: copy ? "" : t.id, name: copy ? `${t.label} (copy)` : t.label, description: t.about, instructions: t.prompt,
           subs: t.slots.map((s) => ({ ...s })), checks: [...t.criteria], steps: String(t.rounds), oneProject: t.oneProject,
           oneBranch: t.oneBranch };
}

// ------------------------------------------------------------------ how an agent stands, in a few words
const STATUS = {
  "planning the next step": ["Planning", "active"], "step under way": ["Working", "active"],
  "waiting for you to approve the step": ["Waiting for you", "attention"], "needs you": ["Needs you", "attention"],
  done: ["Done", "ok"], failed: ["Failed", "error"], stopped: ["Stopped", "idle"],
};

/** An agent's state as a short label and a tone (attention, active, ok, error, idle) for its dot. */
export function statusLabel(a) {
  if (a.paused && !a.over) return { label: "Paused", tone: "idle" };
  if (a.thinking) return { label: "Thinking", tone: "active" };
  const [label, tone] = STATUS[a.state] || [a.state, "idle"];
  return { label, tone };
}

/** What a disabled Start is waiting for: the field to open, from the message formProblem gave. */
export function fieldFor(problem) {
  if (/name/i.test(problem)) return "name";
  if (/write what/i.test(problem)) return "text";
  if (/check/i.test(problem)) return "checks";
  if (/project/i.test(problem)) return "project";
  if (/Claude Code, Codex/.test(problem)) return "workers";
  if (/Steps/.test(problem)) return "steps";
  return "";
}
