// terminALL desktop page: the Agents tab of General Agent Chat, laid out like a macOS app with a sidebar. The
// sidebar lists the agents (those waiting for you marked), with New agent and Agent types; the rest shows what
// you chose. You start an agent by writing what you want, like a chat message. An agent reads as a conversation
// between you, it and its workers, with a dock under it that never scrolls away: the step that waits for you and
// the message field. Its details are in an inspector.
// Python decides and checks everything; this only draws, and asks through the bridge.
// Text from sessions is untrusted: it is only ever inserted with textContent.

import { api, button, el, field, group, growField, micButton, notify, toggle } from "./app.js";
import { WORKERS, activityFor, autoGoesOn, branchFor, heldLine, bubbleFor, describeSettlement, dockMode, draftPayload, fieldFor, formProblem,
         mergeDescribed, nameFrom, navRow, newMessages, pickSelected, projectIn, roundBreak, sessionsLine, slotsLine,
         statusLabel, stepOf, typeEditing, typePayload, typeView } from "./agentlog.js";

const ui = {
  ctx: null,             // {placeCards, seen, reload} from agent.js
  data: null,            // the latest view
  top: null,             // the New agent area's node, kept across redraws (your typing stays)
  selected: null,        // what the tab shows: "new", "types" or an agent's id (pickSelected)
  pending: "",           // an agent just started, shown before the list has it
  panes: null,           // the New agent and Agent types panes
  inspector: false,      // the inspector (ⓘ) is open
  draft: null,           // the agent being written; kept while the window is open, the chat closed or not
  describing: null,      // your text being prepared by the supervisor: {id (null until handed over), text, draft}
  creating: false,
  nodes: new Map(),      // agent id -> its node and what is drawn in it
  plans: new Map(),      // agent id -> the plan text being shown
  editing: null,         // the agent type being edited: typeEditing() fields, and its node
};

const AUTO_LABEL = "Auto mode";

/** Clears what belongs to one opening of the chat (the draft you were writing stays). */
export function resetAgents() {
  if (ui.top) letGo(ui.top.querySelector(".agents-text"));
  for (const node of ui.nodes.values()) letGo(node.field);
  ui.top = null;
  ui.nodes.clear();
}

/** A field that is gone for good: words dictated for it are offered back instead of going into it. */
const letGo = (field) => { if (field) field.dataset.voiceGone = "1"; };

const kinds = () => ((ui.data && ui.data.agentTypes) || []).map((t) => typeView(t, ui.data.maxInstructions));
const kindOf = (id) => kinds().find((k) => k.id === id) || kinds()[0];

function freshDraft(kindId) {
  const k = kindOf(kindId) || { id: kindId, criteria: [], prompt: "", rounds: 6 };
  return { kind: k.id, text: "", name: "", nameTouched: false, goal: "", criteria: [...k.criteria], criteriaTouched: false,
           constraints: [], project: "", projectTouched: false, agents: WORKERS.map(([a]) => a), ask: true,
           rounds: k.rounds, roundsTouched: false, instructions: k.prompt, instructionsTouched: false, preparedText: null };
}

// ------------------------------------------------------------------ the tab: a sidebar and the chosen item
// As in a macOS app with a sidebar: the agents on the left (each with a dot, its name and a short state, those
// waiting for you marked), New agent at the top and Agent types at the bottom; what you chose fills the rest.
// What you chose changes only when you choose, start an agent, or the one shown is removed.
export function drawAgents(box, data, ctx) {
  ui.ctx = ctx;
  ui.data = data;
  if (!ui.draft && kinds().length) ui.draft = freshDraft("product-manager");
  settleDescription(data);
  if (!box.querySelector(".agents-split")) buildSplit(box);
  const agents = data.agents || [];
  if (ui.pending && agents.some((a) => a.id === ui.pending)) ui.pending = "";
  ui.selected = pickSelected(ui.selected, agents, data.cards, ui.pending);
  if (!ui.top) ui.top = newAgentArea();
  refreshNewAgent(data);
  const ids = new Set();
  for (const a of agents) {
    ids.add(a.id);
    let node = ui.nodes.get(a.id);
    if (!node) { node = agentNode(a); ui.nodes.set(a.id, node); }
    drawAgent(node, a, data);
  }
  for (const [id, node] of ui.nodes) if (!ids.has(id)) { letGo(node.field); node.root.remove(); ui.nodes.delete(id); }
  drawNav(box, data);
  showSelected(box);
  drawTypes(box);
}

function buildSplit(box) {
  const split = el("div", "agents-split");
  const side = el("nav", "agents-sidebar");
  side.setAttribute("aria-label", "Agents");
  const head = el("div", "agents-side-head");
  const plus = iconButton("plus", "New agent", () => choose(box, "new"));
  plus.classList.add("agents-new-button");
  head.append(el("span", "agents-side-title", "Agents"), plus);
  const list = el("div", "agents-nav");
  list.addEventListener("keydown", (e) => {          // the arrows move through the list, as in a sidebar
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...side.querySelectorAll(".agents-nav-item")];
    const at = rows.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
    next.focus();
    next.click();
  });
  const foot = el("div", "agents-side-foot");
  const types = navButton("types");
  types.classList.add("agents-types-button");
  types.querySelector(".agents-nav-name").textContent = "Agent types";
  foot.append(types);
  side.append(head, list, foot);
  const detail = el("section", "agents-detail");
  const fresh = el("div", "agents-pane agents-pane-new");
  const freshHead = el("header", "agents-pane-head");
  freshHead.append(el("h2", "agents-title", "New agent"), el("p", "agents-bar-about",
    "Say what you want done. An agent works on it through your Claude Code and Codex sessions, one step at a time."));
  const freshBody = el("div", "agents-pane-inner");
  freshBody.append(freshHead, el("div", "agents-top-slot"));
  fresh.append(freshBody);
  const typesPane = el("div", "agents-pane agents-pane-types");
  const typesBody = el("div", "agents-pane-inner");
  typesBody.append(el("section", "agents-types"));
  typesPane.append(typesBody);
  ui.panes = { new: fresh, types: typesPane };
  split.append(side, detail);
  box.replaceChildren(split);
}

/** A row of the sidebar: a real button (Tab and Enter reach it); `id` is "new", "types" or an agent's id. */
function navButton(id) {
  const b = el("button", "agents-nav-item");
  b.type = "button";
  b.dataset.id = id;
  b.append(el("span", "agents-dot"), el("span", "agents-nav-name", ""), el("span", "agents-badge", ""),
    el("span", "agents-nav-line", ""));
  b.addEventListener("click", () => choose(b.closest(".agents"), id));
  return b;
}

function choose(box, id) {
  if (!box) return;
  ui.selected = id;
  const node = ui.nodes.get(id);
  if (node) node.stuck = true;                         // an agent opens at its latest messages
  drawNav(box, ui.data);
  showSelected(box);
  drawTypes(box);
  if (id === "new" && ui.top) ui.top.querySelector(".agents-text").focus();
  if (node) { node.unseen = 0; drawJump(node); requestAnimationFrame(() => scrollToLatest(node)); }
}

/** The sidebar's rows, in the order of the agents, each brought up to date in place. */
function drawNav(box, data) {
  const list = box.querySelector(".agents-nav");
  const agents = data.agents || [];
  let previous = null;
  const keep = new Set();
  for (const a of agents) {
    keep.add(a.id);
    let row = list.querySelector(`.agents-nav-item[data-id="${CSS.escape(a.id)}"]`);
    if (!row) row = navButton(a.id);
    const r = navRow(a, data.cards);
    row.querySelector(".agents-dot").className = "agents-dot tone-" + r.tone;
    row.querySelector(".agents-nav-name").textContent = r.name;
    const badge = row.querySelector(".agents-badge");
    badge.textContent = r.need ? r.label : "";
    badge.hidden = !r.need;
    row.querySelector(".agents-nav-line").textContent = r.need ? r.line : `${r.label} · ${r.line}`;
    row.title = `${r.name} — ${r.label}\n${r.line}`;          // the row cuts them; the tooltip has them whole
    const expected = previous ? previous.nextSibling : list.firstChild;
    if (row !== expected) list.insertBefore(row, expected);
    previous = row;
  }
  for (const row of [...list.querySelectorAll(".agents-nav-item")]) if (!keep.has(row.dataset.id)) row.remove();
  if (!agents.length) {
    let empty = list.querySelector(".agents-nav-empty");
    if (!empty) list.append(el("p", "agents-nav-empty", "No agents yet."));
  } else list.querySelector(".agents-nav-empty")?.remove();
  for (const row of box.querySelectorAll(".agents-nav-item")) {
    const on = row.dataset.id === ui.selected;
    row.classList.toggle("selected", on);
    row.setAttribute("aria-current", on ? "page" : "false");
  }
  box.querySelector(".agents-new-button").classList.toggle("active", ui.selected === "new");
}

/** Puts the chosen item in the detail pane (moved there only when it changes, so scroll and typing stay). */
function showSelected(box) {
  const detail = box.querySelector(".agents-detail");
  const node = ui.nodes.get(ui.selected);
  const pane = node ? node.root : ui.panes[ui.selected] || ui.panes.new;
  if (pane === ui.panes.new) {
    const slot = pane.querySelector(".agents-top-slot");
    if (ui.top && !slot.contains(ui.top)) slot.replaceChildren(ui.top);
  }
  if (detail.firstChild !== pane) detail.replaceChildren(pane);
}

/** ⌘Enter in the Agents tab acts on the field that has the focus: the new agent starts, or your message goes to
 *  the agent whose field it is. Anywhere else it does nothing. */
export function submitAgentForm() {
  const at = document.activeElement;
  if (ui.top && ui.top.contains(at)) { startAgent(); return; }
  for (const [id, node] of ui.nodes) {
    if (node.composer.contains(at)) { sendMessage(id, node.field); return; }
  }
}

// ------------------------------------------------------------------ a new agent
// What you want, in your words, then three settings in a grouped list (type, project, auto mode), a one-line
// summary of what will start, Customize for the rest, and Start. Everything else waits behind Customize.

/** A small line icon (SVG, so it renders the same size everywhere): check, close, chevron, plus, list or info. */
function icon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "agents-icon icon-" + name);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", { check: "M3.5 8.5 6.5 11.5 12.5 4.5", close: "M4 4 12 12M12 4 4 12", chevron: "M6 3.5 10.5 8 6 12.5",
    plus: "M8 3v10M3 8h10", list: "M6 4.5h7M6 8h7M6 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01",
    info: "M8 7.2V11.5M8 4.6v.01M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z", down: "M8 3v10M3.5 8.5 8 13l4.5-4.5", forward: "M2.5 4 7 8l-4.5 4M8.5 4 13 8l-4.5 4" }[name]);
  svg.append(path);
  return svg;
}

function iconButton(name, label, onClick) {
  const b = el("button", "agents-icon-button");
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.title = label;
  b.append(icon(name));
  b.addEventListener("click", onClick);
  return b;
}

/** A disclosure with a drawn chevron (no glyph). */
function disclosure(className, title) {
  const d = el("details", "agents-disclosure " + className);
  const s = el("summary", "");
  s.append(icon("chevron"), el("span", "", title));
  d.append(s);
  return d;
}

function newAgentArea() {
  const area = el("section", "agents-new");
  area.setAttribute("aria-label", "New agent");
  const say = el("div", "agents-say");
  const text = el("textarea", "agents-text");
  text.rows = 3;
  text.maxLength = 4000;
  text.setAttribute("aria-label", "What do you want done?");
  text.dataset.voiceName = "the New agent text";
  text.addEventListener("input", () => {
    ui.draft.text = text.value;
    growField(text);
    onTextChanged();
  });
  const sayBar = el("div", "agents-say-bar");
  sayBar.append(micButton(text));
  say.append(text, sayBar);
  const type = el("select", "agent-select agents-type-select");
  type.setAttribute("aria-label", "Agent type");
  type.addEventListener("change", () => chooseKind(type.value));
  const project = el("select", "agent-select agents-project");
  project.setAttribute("aria-label", "Project");
  project.addEventListener("change", () => { ui.draft.project = project.value; ui.draft.projectTouched = true; updateDerived(); });
  const auto = toggle(false, (on) => { ui.draft.ask = !on; updateStart(); });
  auto.classList.add("agents-auto-start");
  auto.setAttribute("aria-label", AUTO_LABEL);
  const typeRow = field("Type", "", type);
  typeRow.classList.add("agents-type-row");
  const settings = group("", typeRow, field("Project", "", project),
    field(AUTO_LABEL, "Off: each step waits for your approval (recommended). On: it approves its steps and allows what its "
      + "background runs ask, within its limits; anything risky still waits for you. You can switch it at any time, "
      + "under the agent's message field.", auto));
  settings.classList.add("agents-settings");
  const customize = disclosure("agents-customize", "Customize");
  customize.append(el("div", "agents-preview"));
  const stale = el("div", "agents-stale agent-note", "Your text changed since the supervisor prepared this — prepare again, or start as it is.");
  stale.hidden = true;
  const foot = el("div", "agents-start");
  const why = el("button", "agents-why");
  why.type = "button";
  why.hidden = true;
  why.addEventListener("click", () => showWhatIsMissing());
  const start = button("Start", () => startAgent(), "primary");
  start.classList.add("agents-start-button");
  const words = el("div", "agents-start-words");
  words.append(el("p", "agents-summary", ""), why, el("p", "agents-privacy", ""));
  foot.append(words, start);
  area.append(say, settings, customize, stale, foot);
  return area;
}

/** The type menu, built-in types first; rebuilt when the types change. */
function drawKinds(area) {
  const menu = area.querySelector(".agents-type-select");
  const list = kinds();
  const look = JSON.stringify(list.map((k) => [k.id, k.label]));
  if (menu.dataset.look === look) return;
  menu.dataset.look = look;
  menu.replaceChildren(...list.map((k) => { const o = el("option", "", k.label); o.value = k.id; return o; }));
}

function chooseKind(id) {
  const d = ui.draft;
  const from = kindOf(d.kind), to = kindOf(id);
  if (!to || from.id === to.id) return;
  d.kind = to.id;
  if (!d.criteriaTouched) d.criteria = [...to.criteria];
  if (!d.instructionsTouched) d.instructions = to.prompt;
  if (!d.roundsTouched) d.rounds = to.rounds;
  refreshNewAgent(ui.data);
}

/** Brings the New agent area up to date: the type menu, the projects, the text, whether anyone can supervise. */
function refreshNewAgent(data) {
  const area = ui.top, d = ui.draft;
  if (!area || !d) return;
  if (!kinds().some((k) => k.id === d.kind)) d.kind = kinds()[0].id;     // its type was deleted: the first one
  const k = kindOf(d.kind);
  drawKinds(area);
  const menu = area.querySelector(".agents-type-select");
  if (document.activeElement !== menu) menu.value = d.kind;
  area.querySelector(".agents-type-row .pref-help") || area.querySelector(".agents-type-row .pref-label")
    .append(el("span", "pref-help", ""));
  area.querySelector(".agents-type-row .pref-help").textContent = k ? k.about : "";
  const text = area.querySelector(".agents-text");
  if (text.value !== d.text && document.activeElement !== text) { text.value = d.text; growField(text); }
  text.placeholder = (k && k.id === "product-manager")
    ? "What feature do you want? For example: in mobile-app, retry a request that got a 429 once, after its Retry-After time."
    : "What do you want done, and how will you know it's done? For example: get terminall's tests passing on Python 3.14.";
  const project = area.querySelector(".agents-project");
  const projects = data.agentProjects || [];
  const look = JSON.stringify(projects);
  if (project.dataset.look !== look && document.activeElement !== project) {
    const none = el("option", "", projects.length ? "Choose…" : "No project is open");
    none.value = "";
    project.replaceChildren(none, ...projects.map((p) => { const o = el("option", "", p.name); o.value = p.root; o.title = p.label; return o; }));
    project.dataset.look = look;
  }
  if (!d.project && projects.length === 1) d.project = projects[0].root;
  if (document.activeElement !== project) project.value = d.project;
  area.querySelector(".agents-auto-start").checked = !d.ask;
  if (area.dataset.kind !== d.kind) drawPreview();
  area.dataset.kind = d.kind;
  const prepare = area.querySelector(".agents-prepare");
  if (prepare) {
    prepare.disabled = !data.supervisor || Boolean(ui.describing);
    prepare.textContent = ui.describing ? "Preparing…" : "Fill in with AI";
  }
  updateDerived();
}

function onTextChanged() {
  const d = ui.draft;
  if (!d.projectTouched) {
    const found = projectIn(d.text, (ui.data && ui.data.agentProjects) || []);
    if (found && found !== d.project) {
      d.project = found;
      ui.top.querySelector(".agents-project").value = found;
    }
  }
  if (!d.nameTouched) {
    d.name = nameFrom(d.text);
    const name = ui.top.querySelector(".agents-name");
    if (name) name.value = d.name;
  }
  updateDerived();
}

/** What follows from the text and the choices without a redraw: the summary line, the branch, the staleness. */
function updateDerived() {
  const d = ui.draft, area = ui.top;
  if (!area || !d) return;
  const k = kindOf(d.kind);
  const p = ((ui.data && ui.data.agentProjects) || []).find((x) => x.root === d.project);
  const branch = k.oneBranch ? branchFor(d.name || nameFrom(d.text)) : "";
  const who = k.slots.length ? k.slots.map((s) => s.label).join(", ")
    : d.agents.map((a) => (a === "codex" ? "Codex" : "Claude Code")).join(" or ") || "no workers yet";
  area.querySelector(".agents-summary").textContent = d.text.trim()
    ? [`“${d.name || nameFrom(d.text) || "Untitled"}”`, p ? `in ${p.name}` : "", who, `up to ${d.rounds} steps`, branch && `on ${branch}`]
        .filter(Boolean).join(" · ")
    : "";
  const branchLine = area.querySelector(".agents-branch");
  if (branchLine) branchLine.textContent = branch ? "Its work goes on the branch " + branch + "." : "";
  area.querySelector(".agents-stale").hidden = d.preparedText === null || d.preparedText === d.text.trim();
  updateStart();
}

/** Customize: everything you can still change before it starts, from its type. */
function drawPreview() {
  const area = ui.top, d = ui.draft;
  if (!area || !d) return;
  const k = kindOf(d.kind);
  if (!k) return;
  const preview = area.querySelector(".agents-preview");
  const slotted = k.slots.length > 0;
  const name = el("input", "agent-input agents-name");
  name.type = "text";
  name.maxLength = 80;
  name.value = d.name || nameFrom(d.text);
  name.setAttribute("aria-label", "Name");
  name.placeholder = "Taken from what you write";
  name.addEventListener("input", () => { d.name = name.value; d.nameTouched = true; updateDerived(); });
  const rows = [field("Name", "", name)];
  if (slotted) {
    const team = el("ul", "agents-team");
    for (const s of k.slots) {
      const li = el("li", "");
      li.append(el("b", "", s.label), el("span", "", ` — ${s.worker === "codex" ? "Codex" : "Claude Code"}`
        + (s.instructions ? `: ${s.instructions}` : "")));
      const notes = [s.readOnly && "told not to change files", s.keepsPlan && "its answer is the plan"].filter(Boolean);
      if (notes.length) li.append(el("span", "agents-quiet", ` (${notes.join(", ")})`));
      team.append(li);
    }
    rows.push(wide("Works through", team, "Each one keeps its own session."));
  } else {
    const workers = el("div", "agents-toggles");
    for (const [id, label] of WORKERS) {
      const t = el("button", "btn small agents-toggle", label);
      t.type = "button";
      t.dataset.worker = id;
      t.setAttribute("aria-pressed", String(d.agents.includes(id)));
      t.addEventListener("click", () => {
        d.agents = d.agents.includes(id) ? d.agents.filter((a) => a !== id) : [...d.agents, id];
        t.setAttribute("aria-pressed", String(d.agents.includes(id)));
        updateDerived();
      });
      workers.append(t);
    }
    rows.push(field("Workers", "Any open session of these can take a step.", workers));
  }
  rows.push(wide("Done when", listEditor(d.criteria, "Add a check", "For example: pytest passes",
    () => { d.criteriaTouched = true; updateStart(); }), "It says it's done only when every one is met.", "agents-checks-editor"));
  rows.push(wide("Limits", listEditor(d.constraints, "Add a limit", "For example: Don't push", () => {}), "Optional. Added to every step."));
  const rounds = el("input", "agent-input agents-rounds");
  rounds.type = "number";
  rounds.min = "1";
  rounds.max = "30";
  rounds.value = String(d.rounds);
  rounds.setAttribute("aria-label", "Steps");
  rounds.addEventListener("input", () => { d.rounds = rounds.value; d.roundsTouched = true; updateDerived(); });
  rows.push(field("Steps", "Then it asks you for more.", rounds));
  const instructions = el("textarea", "agent-input agents-instructions-field");
  instructions.rows = 7;
  instructions.maxLength = k.maxPrompt || 6000;
  instructions.value = d.instructions;
  instructions.setAttribute("aria-label", "Instructions");
  instructions.addEventListener("input", () => { d.instructions = instructions.value; d.instructionsTouched = true; });
  const reset = button("Use the default", () => { d.instructions = k.prompt; d.instructionsTouched = false; instructions.value = k.prompt; }, "small");
  const own = wide("Instructions", instructions, slotted
    ? "Who the agent is. How its sub-agents work is always added." : "Who the agent is and how it should work.");
  own.querySelector(".agents-wide-head").append(reset);
  rows.push(own);
  const prepare = button("Fill in with AI", () => prepareWithAI(), "small");
  prepare.classList.add("agents-prepare");
  const ai = field("Let the supervisor read your text", "It suggests a name, checks and limits, and keeps what you set yourself.", prepare);
  rows.push(ai);
  const g = group("", ...rows);
  g.classList.add("agents-preview-group");
  preview.replaceChildren(g, el("p", "agents-branch agents-quiet", ""));
  refreshPrepare();
  updateDerived();
}

function refreshPrepare() {
  const prepare = ui.top && ui.top.querySelector(".agents-prepare");
  if (!prepare) return;
  prepare.disabled = !ui.data.supervisor || Boolean(ui.describing);
  prepare.textContent = ui.describing ? "Preparing…" : "Fill in with AI";
}

/** A row of a grouped list whose control needs the whole width (a list, a long text). */
function wide(title, body, help = "", className = "") {
  const row = el("div", "pref agents-wide " + className);
  const head = el("div", "agents-wide-head");
  const label = el("div", "pref-label");
  label.append(el("span", "pref-name", title));
  if (help) label.append(el("span", "pref-help", help));
  head.append(label);
  row.append(head, body);
  return row;
}

/** An editable list (checks, limits): one field per item, a remove button on each, and an add button. Typing
 *  changes the list in place; adding or removing redraws only the list. */
function listEditor(items, addLabel, placeholder, changed) {
  const box = el("div", "agents-list-editor");
  const draw = (focusLast = false) => {
    const rows = items.map((value, i) => {
      const row = el("div", "agents-list-row");
      const f = el("input", "agent-input");
      f.type = "text";
      f.value = value;
      f.maxLength = 600;
      f.placeholder = placeholder;
      f.setAttribute("aria-label", `${addLabel.replace("Add a ", "")} ${i + 1}`);
      f.addEventListener("input", () => { items[i] = f.value; changed(); });
      row.append(f, iconButton("close", "Remove", () => { items.splice(i, 1); changed(); draw(); }));
      return row;
    });
    const add = el("button", "agents-add", addLabel);
    add.type = "button";
    add.addEventListener("click", () => { items.push(""); changed(); draw(true); });
    box.replaceChildren(...rows, add);
    if (focusLast && rows.length) rows[rows.length - 1].querySelector("input").focus();
  };
  draw();
  return box;
}

/** Start, and the words next to it: the one-line summary, what is still missing (a button that takes you there),
 *  and what starting sends. */
function updateStart() {
  const area = ui.top, d = ui.draft, data = ui.data;
  if (!area || !d) return;
  const start = area.querySelector(".agents-start-button");
  const k = kindOf(d.kind);
  const problem = !d.text.trim() ? "" : data.supervisor ? formProblem(draftPayload(d, k), k) : "";
  const why = area.querySelector(".agents-why");
  why.hidden = !problem;
  why.textContent = problem;
  const privacy = area.querySelector(".agents-privacy");
  privacy.classList.toggle("warn", !data.supervisor);
  privacy.textContent = !data.supervisor
    ? "An agent needs an AI supervisor: in Settings › Agent, choose Claude Code or Codex with your plan, or your Anthropic API key."
    : `${data.supervisor} supervises it and reads each step's answer, which can include code`
      + (data.provider === "anthropic" ? " (sent to the Anthropic API)" : "") + ". "
      + (d.ask ? "Nothing reaches a session before you approve the step."
        : "Auto mode: it approves its steps and allows what its background runs ask, without asking you.");
  start.disabled = !d.text.trim() || Boolean(problem) || !data.supervisor || ui.creating;
}

/** Takes you to the field a disabled Start is waiting for. */
function showWhatIsMissing() {
  const d = ui.draft, k = kindOf(d.kind);
  const where = fieldFor(formProblem(draftPayload(d, k), k));
  const area = ui.top;
  if (where === "text") { area.querySelector(".agents-text").focus(); return; }
  if (where === "project") { area.querySelector(".agents-project").focus(); return; }
  area.querySelector(".agents-customize").open = true;
  const target = { name: ".agents-name", checks: ".agents-checks-editor input, .agents-checks-editor .agents-add",
                   workers: ".agents-toggle", steps: ".agents-rounds" }[where];
  const node = target && area.querySelector(target);
  if (node) node.focus();
}

async function startAgent() {
  const d = ui.draft;
  if (ui.creating || !d) return;
  const k = kindOf(d.kind);
  const payload = draftPayload(d, k);
  const problem = formProblem(payload, k);
  if (problem) { notify(problem, "warning", 5); return; }
  ui.creating = true;
  updateStart();
  let r;
  try {
    r = await api.agents_create(payload);
  } catch (e) {
    r = { error: "The agent couldn't be started — try again." };
  }
  ui.creating = false;
  if (r.error) { notify(r.error, "warning", 6); updateStart(); return; }
  if (ui.draft === d) {                                // the draft that was sent: done with it
    ui.draft = freshDraft(d.kind);
    ui.top = null;
    const slot = document.querySelector(".agents-top-slot");
    if (slot) slot.replaceChildren();
  }
  ui.selected = ui.pending = r.id;                     // and the new agent is shown
  notify(`“${payload.name}” started — it is planning its first step`, "information", 4);
  if (ui.ctx) ui.ctx.reload();
}

// ---- prepared by the supervisor (optional)
async function prepareWithAI() {
  const d = ui.draft;
  const text = d.text.trim();
  if (!text) { notify("Write what the agent should do first", "warning", 3); return; }
  if (ui.describing) return;
  const pending = ui.describing = { id: null, text, draft: d };
  refreshNewAgent(ui.data);
  let r;
  try {
    r = await api.agents_describe(text);
  } catch (e) {
    r = { error: "Your text couldn't be handed over — try again." };
  }
  if (r.error) {
    ui.describing = null;
    refreshNewAgent(ui.data);
    notify(r.error, "warning", 6);
    return;
  }
  pending.id = r.id;
  refreshPrepare();
  if (ui.ctx) ui.ctx.reload();
}

function settleDescription(data) {
  const p = ui.describing;
  const r = describeSettlement(p, data.described);
  if (!r) return;
  ui.describing = null;
  if (ui.draft !== p.draft) return;                    // that draft was started or replaced: nothing to fill
  if (!r.ok) { notify(r.error, "warning", 6); return; }
  const k = kindOf(ui.draft.kind);
  ui.draft = mergeDescribed(ui.draft, k, r.form);
  ui.draft.preparedText = p.text;
  if (ui.top) {
    ui.top.querySelector(".agents-project").value = ui.draft.project;
    drawPreview();
  }
  if (r.questions.length) notify("Check these: " + r.questions.join(" · "), "warning", 10);
  else notify("Prepared — look it over, then start the agent", "information", 4);
}

// ------------------------------------------------------------------ an agent: a header, its conversation, a dock
// The header says who it is, its state, where it stands and how many checks are met, with its few actions.
// The conversation scrolls on its own, newest at the bottom, a divider at each round. The dock under it never
// scrolls away: the step while it waits for you (to approve it, choose its session, or allow what its run asks),
// then, once it is on its way, one line about who has it and what it does (its details and Stop beside it), and
// the message field. The details a developer looks at now and then are in the inspector, opened with ⓘ.
function agentNode(a) {
  const root = el("article", "agents-agent");
  root.dataset.agent = a.id;
  const main = el("div", "agents-main");
  const head = el("header", "agents-head");
  const title = el("div", "agents-head-title");
  const tools = el("div", "agents-head-tools");
  const line = el("p", "agents-head-line", "");
  const progress = el("div", "agents-progress");
  const phases = el("ol", "agents-phases");
  phases.setAttribute("aria-label", "Progress");
  const chip = el("button", "agents-checks-chip");
  chip.type = "button";
  chip.addEventListener("click", () => setInspector(true));
  progress.append(phases, chip);
  head.append(title, tools, line, progress);
  const conversation = conversationArea();
  const dock = el("div", "agents-dock");
  const held = el("p", "agents-held", "");
  held.setAttribute("role", "alert");
  held.hidden = true;
  const step = el("div", "agent-cards agents-step");
  step.setAttribute("aria-label", "The step that waits for you");
  const activity = activityBar();
  const composer = composerArea(a.id);
  dock.append(activity.bar, activity.details, held, step, composer.box);     // the line over what its run asks
  main.append(head, conversation.timeline, dock);
  const inspector = el("aside", "agents-inspector");
  inspector.setAttribute("aria-label", "About this agent");
  const inspectorHead = el("div", "agents-inspector-head");
  inspectorHead.append(el("span", "agents-inspector-title", "About this agent"),
    iconButton("close", "Close the inspector", () => setInspector(false)));
  const checks = el("ul", "agents-criteria");
  checks.setAttribute("aria-label", "Done when");
  const about = el("div", "agents-about agents-about-body");
  inspector.append(inspectorHead, el("span", "agents-section-title", "Done when"), checks, about);
  root.append(main, inspector);
  const node = { root, title, tools, line, phases, chip, ...conversation, dock, held, step, activity, composer: composer.box,
                 field: composer.field, send: composer.send, extra: composer.extra, mode: composer.mode, mic: composer.mic, inspector, checks, about,
                 shown: new Set(), look: "", stuck: true, unseen: 0, lastRound: undefined };
  activity.node = node;
  followLatest(node, main);
  return node;
}

/** The conversation: the messages, a "thinking" row under them, and a button back to the newest ones. */
function conversationArea() {
  const timeline = el("div", "agents-timeline");
  const talk = el("ol", "agents-talk");
  talk.setAttribute("aria-label", "Conversation");
  talk.setAttribute("aria-live", "polite");
  const thinking = el("div", "agents-thinking");
  thinking.setAttribute("role", "status");
  thinking.append(el("span", "agents-thinking-dots"), el("span", "", "Planning the next step…"));
  thinking.hidden = true;
  const jump = el("button", "agents-jump");
  jump.type = "button";
  jump.hidden = true;
  timeline.append(talk, thinking, jump);
  return { timeline, talk, thinking, jump };
}

/** The line about a step under way, its details (the step as sent, what its run did) and Stop. */
function activityBar() {
  const bar = el("div", "agents-activity");
  bar.setAttribute("role", "status");
  bar.hidden = true;
  const words = el("div", "agents-activity-words");
  const text = el("span", "agents-activity-text", "");
  const doing = el("span", "agents-activity-doing", "");
  words.append(text, doing);
  const toggle = el("button", "agents-tool agents-activity-toggle", "Details");
  toggle.type = "button";
  const stop = el("button", "agents-tool agents-activity-stop", "Stop the run");
  stop.type = "button";
  bar.append(el("span", "agents-pulse"), words, toggle, stop);
  const details = el("div", "agent-cards agents-activity-details");
  details.hidden = true;
  const parts = { bar, text, doing, toggle, stop, details, open: false, card: "", node: null };
  toggle.addEventListener("click", () => {
    parts.open = !parts.open;
    details.hidden = !parts.open;
    toggle.setAttribute("aria-expanded", String(parts.open));
    toggle.textContent = parts.open ? "Hide details" : "Details";
    if (parts.node && parts.node.stuck) scrollToLatest(parts.node);
  });
  stop.addEventListener("click", async () => {
    const id = parts.card;                            // the run this button was drawn for, whatever comes next
    stop.disabled = true;
    const r = await api.agent_run_stop(id);
    if (r.error) notify(r.error, "warning", 4);
    stop.disabled = false;
    if (ui.ctx) ui.ctx.reload();
  });
  return parts;
}

/** The message field, its Send button and the place for Try again. */
function composerArea(id) {
  const box = el("div", "agents-composer");
  const field_ = el("textarea", "agents-message");
  field_.rows = 1;
  field_.maxLength = 2000;
  field_.setAttribute("aria-label", "Message to the agent");
  field_.dataset.voiceKey = id;                       // dictation goes into this agent's field, whichever is shown
  field_.dataset.voiceName = "the agent's message field";
  field_.addEventListener("input", () => growField(field_));
  const send = button("Send", () => sendMessage(id, field_), "primary small");
  send.classList.add("agents-send");
  const bar = el("div", "agents-composer-bar");
  const mode = el("div", "agents-mode");               // auto mode, under the field as Claude Code shows its mode
  const extra = el("div", "agents-tools");
  const mic = micButton(field_);
  bar.append(mode, extra, el("span", "agents-hint-key", "⌘Enter"), mic, send);
  box.append(field_, bar);
  return { box, field: field_, send, extra, mode, mic };
}

/** The conversation stays at its newest message while you are there, also when the dock grows or shrinks;
 *  scrolled up, new messages are counted on the button that takes you back. */
function followLatest(node, main) {
  const { timeline, jump, root } = node;
  timeline.addEventListener("scroll", () => {
    node.stuck = timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 32;
    if (node.stuck) { node.unseen = 0; drawJump(node); }
  });
  jump.addEventListener("click", () => { node.stuck = true; scrollToLatest(node); node.unseen = 0; drawJump(node); });
  new ResizeObserver(() => {
    if (node.stuck) scrollToLatest(node);
    // where the conversation is: in a narrow window the inspector floats over it alone, never over the header or
    // the dock, so what you act on stays in reach
    root.style.setProperty("--timeline-top", timeline.offsetTop + "px");
    root.style.setProperty("--timeline-bottom", Math.max(0, main.clientHeight - timeline.offsetTop - timeline.offsetHeight) + "px");
  }).observe(timeline);
}

function scrollToLatest(node) {
  node.timeline.scrollTop = node.timeline.scrollHeight;
}

function drawJump(node) {
  node.jump.hidden = node.stuck || !node.unseen;
  node.jump.replaceChildren(el("span", "", `${node.unseen} new message${node.unseen === 1 ? "" : "s"}`), icon("down"));
  node.jump.setAttribute("aria-label", `Show the ${node.unseen} new message${node.unseen === 1 ? "" : "s"}`);
}

/** Opens or closes the inspector, for every agent (it is one place, wherever you are). */
function setInspector(open) {
  ui.inspector = open;
  for (const node of ui.nodes.values()) {
    node.root.classList.toggle("inspecting", open);
    const b = node.tools.querySelector(".agents-info");
    if (b) b.setAttribute("aria-pressed", String(open));
  }
}

function drawAgent(node, a, data) {
  const look = JSON.stringify([a.name, a.state, a.note, a.round, a.limit, a.paused, a.mode, a.thinking, a.over, a.canReply,
    a.removable, a.phase, a.slots, a.plan, a.criteriaMet, a.branch, a.instructions, a.supervisor, a.messages.length]);
  if (node.look !== look) {
    node.look = look;
    drawFrame(node, a);
  }
  node.root.classList.toggle("inspecting", Boolean(ui.inspector));
  const labels = Object.fromEntries(a.slots.map((s) => [s.id, s.label]));
  appendMessages(node, a, labels);
  node.thinking.hidden = !a.thinking;
  drawDock(node, stepOf(a, data.cards), labels, autoGoesOn(a), a.over || a.paused);
  node.held.textContent = heldLine(a);
  node.held.hidden = !node.held.textContent || node.step.hidden;
  if (node.stuck) scrollToLatest(node);
}

/** The conversation grows: only new messages are added (a divider before each new round), so what you opened
 *  and where you scrolled stay. */
function appendMessages(node, a, labels) {
  const added = newMessages(a.messages, node.shown);
  let unseen = 0;
  for (const m of added) {
    node.shown.add(m.key);
    const divider = roundBreak(node.lastRound, m);
    if (divider) {
      const li = el("li", "agents-round", divider);
      li.setAttribute("role", "separator");
      node.talk.append(li);
    }
    if (m.round > 0) node.lastRound = m.round;
    const li = bubble(m, a, labels);
    node.talk.append(li);
    if (!li.classList.contains("detail") || node.talk.classList.contains("show-details")) unseen += 1;
  }
  if (!node.stuck) node.unseen += unseen;
  drawJump(node);
}

/** The dock: the step's card while it waits for you; once it is on its way, one line about it, with the card
 *  behind Details. The card is always in one of the two places, so it is drawn once and keeps what you opened. */
function drawDock(node, card, labels, auto, still) {
  const mode = dockMode(card, auto);
  const shown = card ? [{ ...card, slotLabel: labels[card.slot] || "" }] : [];
  node.step.hidden = mode !== "decide";
  ui.ctx.placeCards(mode === "decide" ? node.step : node.activity.details, shown, ui.ctx.seen);
  drawActivity(node.activity, card, mode, labels, still);
}

/** The line about a step under way. `still`: the agent is paused or over (a step already sent goes on, but the
 *  line doesn't pulse as if the agent were waiting for it). */
function drawActivity(parts, card, mode, labels, still) {
  const show = mode === "working";                    // waiting for you, the step's own card has the room
  parts.bar.hidden = !show;
  parts.details.hidden = !show || !parts.open;
  if (!show) return;
  const line = activityFor(card, labels[card.slot] || "");
  parts.bar.classList.toggle("tone-ask", line.tone === "ask");
  parts.bar.classList.toggle("still", Boolean(still));
  parts.text.textContent = line.text;
  parts.doing.textContent = line.doing;
  parts.doing.hidden = !line.doing;
  parts.toggle.setAttribute("aria-expanded", String(parts.open));
  parts.stop.hidden = !card.running || Boolean(card.stopping);
  parts.card = card.id;
}

/** Everything about the agent that changes with its state: the header, its actions, the field, the inspector. */
function drawFrame(node, a) {
  drawTitle(node, a);
  drawProgress(node, a);
  drawTools(node, a);
  drawComposer(node, a);
  drawInspector(node, a);
}

function drawTitle(node, a) {
  const status = statusLabel(a);
  node.root.dataset.tone = status.tone;
  const name = el("h2", "agents-item-name", a.name);
  name.title = a.name;
  node.title.replaceChildren(name, el("span", "agents-status tone-" + status.tone, status.label));
  if (a.mode === "auto" && !a.over) node.title.append(autoBadge());
  node.line.textContent = a.note || a.goal;
}

/** The phases it goes through and the "Done when" checks, in the header and in the inspector. */
function drawProgress(node, a) {
  node.phases.hidden = !a.phases.length;
  node.phases.replaceChildren(...a.phases.map((p, i) => {
    const li = el("li", i < a.phase ? "done" : i === a.phase ? "now" : "", p);
    if (i === a.phase) li.setAttribute("aria-current", "step");
    return li;
  }));
  const met = new Map((a.criteriaMet || []).map((c) => [c.criterion, c]));
  const count = a.criteria.filter((c) => met.get(c) && met.get(c).met).length;
  node.chip.replaceChildren(icon(count === a.criteria.length && count ? "check" : "list"),
    el("span", "", `Done when · ${count} of ${a.criteria.length}`));
  node.chip.classList.toggle("all", count === a.criteria.length && count > 0);
  node.chip.title = "Show the checks in the inspector";
  node.checks.replaceChildren(...a.criteria.map((c) => {
    const seen = met.get(c);
    const li = el("li", seen && seen.met ? "met" : "");
    const mark = el("span", "agents-mark");
    if (seen && seen.met) mark.append(icon("check"));
    mark.setAttribute("aria-label", seen && seen.met ? "Met" : "Not yet");
    li.append(mark, el("span", "", c));
    if (seen && seen.met && seen.evidence) li.title = seen.evidence;
    return li;
  }));
}

/** The header's actions: every message, pause, stop, remove, and the inspector. Auto mode is under the field. */
function drawTools(node, a) {
  const all = el("button", "agents-tool agents-show-all", "All messages");
  all.type = "button";
  all.setAttribute("aria-pressed", String(node.talk.classList.contains("show-details")));
  all.title = "Also show the supervisor's routine decisions and terminALL's notes, each with its raw JSON";
  all.addEventListener("click", () => {
    const on = !node.talk.classList.contains("show-details");
    node.talk.classList.toggle("show-details", on);
    all.setAttribute("aria-pressed", String(on));
    if (node.stuck) scrollToLatest(node);
  });
  const tools = [all];
  if (!a.over) {
    tools.push(button(a.paused ? "Resume" : "Pause", async () => {
      const r = await api.agents_pause(a.id, !a.paused);
      if (r.error) notify(r.error, "warning", 5);
      ui.ctx.reload();
    }, "small"));
    tools.push(twoClicks("Stop", "Stop it?", async () => {
      const r = await api.agents_stop(a.id);
      notify(r.error || "Agent stopped. A step already typed into a session goes on there.", r.error ? "warning" : "information", 5);
      ui.ctx.reload();
    }));
  }
  if (a.removable && (a.over || a.state === "needs you")) {
    tools.push(twoClicks("Remove", "Remove it?", async () => {
      const r = await api.agents_remove(a.id);
      notify(r.error || "Agent removed", r.error ? "warning" : "information", 3);
      ui.ctx.reload();
    }));
  }
  const info = iconButton("info", "About this agent", () => setInspector(!ui.inspector));
  info.classList.add("agents-info");
  info.setAttribute("aria-pressed", String(Boolean(ui.inspector)));
  tools.push(info);
  node.tools.replaceChildren(...tools);
}

/** "Auto mode on", as Claude Code shows it: the agent approves its steps and allows what its runs ask. */
function autoBadge() {
  const badge = el("span", "agents-auto-badge");
  badge.append(icon("forward"), el("span", "", "Auto mode on"));
  badge.title = "The agent approves its steps itself and allows what its background runs ask, without asking you";
  return badge;
}

/** The switch for auto mode. The agent it was drawn for is the one it changes, whatever is shown by then. */
function autoSwitch(a) {
  const on = a.mode === "auto";
  const b = el("button", "agents-auto");
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(on));
  b.append(el("span", "agents-auto-track"), el("span", "agents-auto-label", on ? "Auto mode on" : "Auto mode off"));
  b.title = on ? "Turn auto mode off: every step waits for your approval again"
    : "Turn auto mode on: the agent approves its steps and allows what its background runs ask, without asking you";
  b.addEventListener("click", async () => {
    const id = a.id, want = !on;
    b.disabled = true;
    const r = await api.agents_mode(id, want);
    if (r.error) notify(r.error, "warning", 5);
    else notify(want ? "Auto mode on: the agent goes on without asking you" : "Auto mode off: each step waits for you",
                "information", 4);
    if (ui.ctx) ui.ctx.reload();
  });
  return b;
}

/** Talking to it: what the field invites, whether it can be used now, and Try again after a failed step. */
function drawComposer(node, a) {
  node.field.placeholder = a.state === "waiting for you to approve the step"
    ? "Not what you want? Say what to change, and it writes the step again."
    : a.over ? "Give it more to do, and it carries on." : `Message ${a.name}`;
  node.field.disabled = !a.canReply;
  node.field.dataset.voiceName = `the message field of ${a.name}`;
  node.send.disabled = !a.canReply;
  node.mic.disabled = !a.canReply && !(node.mic.getAttribute("aria-pressed") === "true");
  node.composer.classList.toggle("off", !a.canReply);
  node.mode.replaceChildren(...(a.over ? [] : [autoSwitch(a)]));
  node.extra.replaceChildren(...(a.canReply && a.state === "needs you"
    ? [button("Try again", () => sendMessage(a.id, null), "small")] : []));
}

/** The inspector: what it is, and the details you only need now and then. */
function drawInspector(node, a) {
  const facts = [["Type", a.kindLabel], ["Project", a.projects.join(", ")],
    a.slots.length ? ["Sub-agents", slotsLine(a.slots)] : ["Workers", a.agents.map((w) => (w === "codex" ? "Codex" : "Claude Code")).join(", ")],
    a.branch && ["Branch", a.branch], ["Steps", `${a.round} of up to ${a.limit}`],
    ["Steps go", a.mode === "auto" ? "Auto mode: approved by the agent, and what its runs ask is allowed"
      : "After you approve each one"],
    a.supervisor && ["Supervised by", a.supervisor]].filter(Boolean);
  const list = el("dl", "agents-facts");
  for (const [k, v] of facts) {
    const dd = el("dd", "");
    if (k === "Sub-agents") dd.append(...a.slots.map((sl) => el("div", "", slotsLine([sl]))));   // one per line
    else dd.textContent = v;
    list.append(el("dt", "", k), dd);
  }
  const extra = [];
  if (a.plan) {
    const plan = disclosure("agents-plan", `The plan, from step ${a.plan.round}${a.plan.cut ? ` (its first ${a.plan.cut} characters were cut)` : ""}`);
    const pre = el("pre", "agent-prompt agents-plan-text", ui.plans.get(a.id) || "Loading…");
    plan.append(pre);
    plan.addEventListener("toggle", async () => {
      if (!plan.open) return;
      const r = await api.agents_plan(a.id);
      ui.plans.set(a.id, r.text || r.error);
      pre.textContent = r.text || r.error;
    });
    extra.push(plan);
  }
  const own = disclosure("agents-plan", "Its instructions");
  own.append(el("pre", "agent-prompt agents-instructions-text", a.instructions || ""));
  extra.push(own);
  node.about.replaceChildren(el("span", "agents-section-title", "Details"), list, ...extra);
}

function bubble(m, a, labels) {
  const b = bubbleFor(m, "Agent", labels);            // its name is in the head above; each bubble needn't repeat it
  const li = el("li", `agents-bubble from-${b.side}` + (b.tone ? " t-" + b.tone : "") + (b.detail ? " detail" : ""));
  const head = el("div", "agents-bubble-head");
  const avatar = el("span", "agents-avatar", b.who.trim().charAt(0).toUpperCase());
  avatar.setAttribute("aria-hidden", "true");
  head.append(avatar, el("span", "agents-bubble-who", b.who), el("span", "agents-bubble-time", m.time));
  const raw = el("button", "agents-raw-toggle", "As sent");
  raw.type = "button";
  raw.title = "This message as it was sent, in the agents' format (terminall-agents/1)";
  raw.setAttribute("aria-expanded", "false");
  const pre = el("pre", "agents-raw", m.raw);
  pre.hidden = true;
  raw.addEventListener("click", () => { pre.hidden = !pre.hidden; raw.setAttribute("aria-expanded", String(!pre.hidden)); });
  head.append(raw);
  li.append(head, el("div", "agents-bubble-title", b.title));
  if (b.lines.length) {
    const ul = el("ul", "agents-bubble-lines");
    for (const line of b.lines) ul.append(el("li", "", line));
    li.append(ul);
  }
  li.append(pre);
  return li;
}

async function sendMessage(id, field) {
  const text = field ? field.value.trim() : "";
  if (field && !text) { notify("Write your message first", "warning", 3); return; }
  const r = await api.agents_reply(id, text);
  if (r.error) { notify(r.error, "warning", 5); return; }
  if (field && field.value.trim() === text) { field.value = ""; growField(field); }   // only if it still holds what was sent
  if (ui.ctx) ui.ctx.reload();
}

/** A button that acts on the second click within 4 seconds; the first one says what will happen. */
function twoClicks(label, ask, act) {
  const b = el("button", "btn small agent-chain-remove", label);
  b.type = "button";
  let armed = null;
  b.addEventListener("click", async () => {
    if (!armed) {
      b.textContent = ask;
      b.classList.add("armed");
      armed = setTimeout(() => { armed = null; b.textContent = label; b.classList.remove("armed"); }, 4000);
      return;
    }
    clearTimeout(armed);
    b.disabled = true;
    await act();
  });
  return b;
}

// ------------------------------------------------------------------ agent types: defined once, used by any agent
/** The Agent types panel: every type (built-in ones first) with what it works through and how many sessions it
 *  needs, Use, Duplicate, Edit and Delete; and the editor, for a new type or one of yours. Drawn again only when
 *  the types change or you act on it (never while you type in the editor). */
function drawTypes(box) {
  const panel = ui.panes && ui.panes.types.querySelector(".agents-types");
  if (!panel || ui.selected !== "types") return;
  const list = kinds();
  const look = JSON.stringify([list, Boolean(ui.editing), ui.editing && ui.editing.key]);
  if (panel.dataset.look === look) return;
  panel.dataset.look = look;
  const head = el("div", "agents-types-head");
  head.append(el("b", "", "Agent types"), el("span", "muted", "What an agent is: its instructions, the sub-agents it hands "
    + "work to, how it knows it is done, and its limits. An agent keeps its type as it was when it started."),
    button("New agent type", () => editType(box, null), "small"));
  const rows = list.map((t) => {
    const row = el("div", "agents-type");
    const text = el("div", "agents-type-text");
    const title = el("div", "");
    title.append(el("b", "", t.label));
    if (t.builtin) title.append(el("span", "agent-step", "built in"));
    text.append(title, el("div", "muted", t.about || ""), el("div", "muted agents-type-subs",
      (t.slots.length ? "Works through " + t.slots.map((s) => `${s.label} (${s.worker === "codex" ? "Codex" : "Claude Code"})`).join(", ")
        + " · needs at most " + sessionsLine(t.sessions) : "Any session of the workers you choose")
      + ` · up to ${t.rounds} steps`));
    const actions = el("div", "agents-type-actions");
    actions.append(button("Use", () => { chooseKindFromTypes(box, t.id); }, "small primary"),
      button("Duplicate", () => editType(box, t, true), "small"));
    if (!t.builtin) {
      actions.append(button("Edit", () => editType(box, t), "small"));
      actions.append(twoClicks("Delete", "Delete it? Agents already working keep it", async () => {
        const r = await api.agent_type_delete(t.id);
        notify(r.error || `“${t.label}” deleted`, r.error ? "warning" : "information", 4);
        ui.ctx.reload();
      }));
    }
    row.append(text, actions);
    return row;
  });
  panel.replaceChildren(head, ...(ui.editing ? [ui.editing.node] : []), ...rows);
  if (ui.editing && ui.editing.fresh) { ui.editing.fresh = false; ui.editing.node.querySelector(".agents-type-name").focus(); }
}

function chooseKindFromTypes(box, id) {
  choose(box, "new");
  chooseKind(id);
  refreshNewAgent(ui.data);
}

/** Opens the editor: for a new type (t null), a copy of `t` (copy), or one of yours (t). */
function editType(box, t, copy = false) {
  const e = t ? typeEditing(t, copy) : { id: "", name: "", description: "", instructions: "", subs: [], checks: [], steps: "6",
                                         oneProject: false, oneBranch: false };
  ui.editing = { key: Date.now(), fields: e, node: typeEditor(box, e), fresh: true };
  ui.selected = "types";
  drawTypes(box);
}

function typeEditor(box, e) {
  const form = el("div", "agents-type-editor");
  form.setAttribute("aria-label", e.id ? "Edit agent type" : "New agent type");
  const field = (label, node, hint = "") => {
    const wrap = el("label", "agents-field");
    wrap.append(el("span", "agent-label", label), node);
    if (hint) wrap.append(el("span", "agents-hint muted", hint));
    return wrap;
  };
  const name = el("input", "agent-input agents-type-name");
  name.type = "text"; name.maxLength = 80; name.value = e.name; name.placeholder = "e.g. Reviewer and fixer";
  name.addEventListener("input", () => { e.name = name.value; });
  const about = el("input", "agent-input");
  about.type = "text"; about.maxLength = 300; about.value = e.description; about.placeholder = "One line: what it is for";
  about.addEventListener("input", () => { e.description = about.value; });
  const prompt = el("textarea", "agent-input agents-instructions-field");
  prompt.rows = 8; prompt.maxLength = (ui.data && ui.data.maxInstructions) || 6000; prompt.value = e.instructions;
  prompt.placeholder = "You are a … Your responsibilities are: 1. … 2. …";
  prompt.addEventListener("input", () => { e.instructions = prompt.value; });
  const subs = el("div", "agents-subs");
  const drawSubs = () => {
    subs.replaceChildren(...e.subs.map((sub, i) => {
      const row = el("div", "agents-sub");
      const label = el("input", "agent-input");
      label.type = "text"; label.maxLength = 40; label.value = sub.label; label.placeholder = "Name, e.g. Reviewer";
      label.setAttribute("aria-label", `Sub-agent ${i + 1} name`);
      label.addEventListener("input", () => { sub.label = label.value; });
      const worker = el("select", "agent-select");
      worker.setAttribute("aria-label", `Sub-agent ${i + 1} worker`);
      for (const [id, text] of WORKERS) { const o = el("option", "", text); o.value = id; worker.append(o); }
      worker.value = sub.worker;
      worker.addEventListener("change", () => { sub.worker = worker.value; });
      const what = el("input", "agent-input");
      what.type = "text"; what.maxLength = 600; what.value = sub.instructions || ""; what.placeholder = "What it does, e.g. Reviews the code and lists problems";
      what.setAttribute("aria-label", `Sub-agent ${i + 1} instructions`);
      what.addEventListener("input", () => { sub.instructions = what.value; });
      const ro = el("label", "agents-check");
      const roBox = el("input", ""); roBox.type = "checkbox"; roBox.checked = Boolean(sub.readOnly);
      roBox.addEventListener("change", () => { sub.readOnly = roBox.checked; });
      ro.append(roBox, el("span", "", "Told not to change files"));
      const plan = el("label", "agents-check");
      const planBox = el("input", ""); planBox.type = "checkbox"; planBox.checked = Boolean(sub.keepsPlan);
      planBox.addEventListener("change", () => {
        e.subs.forEach((x) => { x.keepsPlan = false; });           // only one sub-agent's answer is the plan
        sub.keepsPlan = planBox.checked;
        drawSubs();
      });
      plan.append(planBox, el("span", "", "Its answer is the plan"));
      const remove = iconButton("close", `Remove sub-agent ${i + 1}`, () => { e.subs.splice(i, 1); drawSubs(); });
      const line = el("div", "agents-sub-line");
      line.append(label, worker, remove);
      row.append(line, what, ro, plan);
      return row;
    }), button("+ Add a sub-agent", () => {
      if (e.subs.length >= 4) { notify("An agent type has at most 4 sub-agents", "warning", 4); return; }
      e.subs.push({ label: "", worker: "claude", instructions: "", readOnly: false, keepsPlan: false });
      drawSubs();
      subs.querySelectorAll(".agents-sub input[type=text]")[(e.subs.length - 1) * 2].focus();
    }, "small agents-add"));
  };
  drawSubs();
  const steps = el("input", "agent-input agents-rounds");
  steps.type = "number"; steps.min = "1"; steps.max = "30"; steps.value = e.steps;
  steps.setAttribute("aria-label", "Steps before it asks you for more");
  steps.addEventListener("input", () => { e.steps = steps.value; });
  const stepsLine = el("div", "agents-rounds-line");
  stepsLine.append(el("span", "", "Up to "), steps, el("span", "", " steps, then it asks you for more."));
  const flag = (text, key) => {
    const wrap = el("label", "agents-check");
    const b = el("input", ""); b.type = "checkbox"; b.checked = Boolean(e[key]);
    b.addEventListener("change", () => { e[key] = b.checked; });
    wrap.append(b, el("span", "", text));
    return wrap;
  };
  const actions = el("div", "agent-actions");
  actions.append(button(e.id ? "Save changes" : "Save agent type", async () => {
    const r = await api.agent_type_save(typePayload(e));
    if (r.error) { notify(r.error, "warning", 6); return; }
    if (r.warning) notify(r.warning, "warning", 6);
    notify(`“${e.name.trim()}” saved — choose it when you start an agent`, "information", 4);
    ui.editing = null;
    ui.ctx.reload();
  }, "primary"), button("Cancel", () => { ui.editing = null; drawTypes(box); }, ""));
  form.append(el("h3", "agents-form-title", e.id ? "Edit agent type" : "New agent type"),
    field("Name", name), field("Description (optional)", about),
    field("Instructions", prompt, "Who the agent is and what it is responsible for: its supervisor's own prompt."),
    el("span", "agent-label", "Sub-agents (optional, up to 4)"),
    el("span", "agents-hint muted", "Each gets its own session and keeps it. Without sub-agents, an agent of this type uses any "
      + "session of the workers chosen when it starts."), subs,
    el("span", "agent-label", "Done when"), listEditor(e.checks, "Add a check", "e.g. Tests pass", () => {}),
    stepsLine, flag("Works in one project", "oneProject"),
    flag("All the work that changes files goes on one branch, named after the agent", "oneBranch"), actions);
  return form;
}
