// terminALL desktop page. Python builds the data (viewmodel.py); this file only draws it and passes
// the user's input back through the bridge (bridge.py). Text from sessions and terminals is untrusted:
// it is only ever inserted with textContent, never as HTML.

import { rank } from "./fuzzy.js";
import { add, move, overlaps, split, swap } from "./layout.js";
import { TIMELINE_RELOAD_MS, loadTimeline, showTimeline, timelineKey, tl } from "./timeline.js";
import { agentKey, agentSettings, draftAgent, loadAgent, resetAgentTools, showAgent } from "./agent.js";
import { openTagSettings, tagSettings } from "./tags.js";
import { showWorktree, worktreeKey } from "./worktrees.js";
import { clearAfter, fitHeight, insertText, isSubmitKey, keepNewer, oneAtATime, pickAnswer, repliesKey, restoredText,
         sendFrom, stageFor, stagedProblem } from "./composer.js";
import { PROBLEMS, barPlacement, createVoice, dictationView, pinTarget, placement, problemPlacement, wordsTail } from "./voice.js";

const POLL_MS = 1000;

const view = { selected: null, includeClosed: false, filesAll: true, feedAll: true, attention: false };
let state = null;
let api = null;
// The window's settings (settings.py): panel layout on a grid of cells, hidden table columns.
// `config` also carries the defaults and grid limits the layout editor works within.
let config = null;

// ------------------------------------------------------------------ drawing helpers
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Session colours are made for dark backgrounds: on the light theme they are darkened to stay readable. */
function tint(color) {
  if (document.documentElement.dataset.theme !== "light" || !/^#[0-9a-f]{6}$/i.test(color)) return color;
  const n = parseInt(color.slice(1), 16);
  return "#" + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * 0.62).toString(16).padStart(2, "0")).join("");
}

/** Spans are [text, "tone tone", colour?] from viewmodel.py. */
function spans(target, list) {
  target.replaceChildren();
  for (const [text, classes, color] of list || []) {
    const node = el("span", classes ? classes.split(" ").map((c) => "t-" + c).join(" ") : "", text);
    if (color && COLOR_RE.test(color)) node.style.color = tint(color);
    target.append(node);
  }
  return target;
}

/** Activity bars: heights are 0–1, drawn in the row's colour; empty buckets show as a faint dot. */
function sparkline(target, { bars, color }) {
  const box = el("span", "spark");
  bars.forEach((v, i) => {
    const bar = el("span", v ? "bar" + (i >= bars.length - 2 ? " recent" : "") : "bar zero");
    bar.style.height = v ? Math.max(15, Math.round(v * 100)) + "%" : "";
    if (v && COLOR_RE.test(color)) bar.style.background = tint(color);
    box.append(bar);
  });
  target.replaceChildren(box);
}

// ------------------------------------------------------------------ panels
const PANELS = {
  sessions: {
    title: "Sessions", sub: "↑/↓ select · Enter: write · a: closed",
    table: { id: "sessions-table", flex: "doing", drop: ["model", "up", "spark", "out", "kind", "cost", "last", "tags"], selectable: true },
    data: (s) => s.sessions,
  },
  details: { title: "Details", sub: "y: replies", text: true, data: (s) => s.details, tags: true },
  files: {
    title: "Recently edited files", sub: "t: all/selected · d: git diff",
    table: { id: "files-table", flex: "d", drop: ["s", "op"] }, data: (s) => s.files,
  },
  feed: { title: "Live feed", sub: "f: all/selected · ✎ edit ◉ read ⌘ cmd ⤷ agent ✉ message ⎇ commit", feed: true, data: (s) => s.feed },
  commits: {
    title: "Recent commits", table: { id: "commits-table", flex: "m", drop: ["s", "r"] }, data: (s) => s.commits,
  },
};

const panelNodes = {};
const resized = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const id = entry.target.dataset.panel;
    if (panelNodes[id] && panelNodes[id].table) fitColumns(panelNodes[id], PANELS[id].table);
  }
});

const gridArea = (p) => `${p.y + 1} / ${p.x + 1} / span ${p.h} / span ${p.w}`;

/** Builds the panels of a layout ([{id, x, y, w, h}] in grid cells). Safe to call again: the old
 *  panels are dropped and the next draw fills the new ones. */
function buildLayout(layout) {
  const root = document.getElementById("layout");
  resized.disconnect();
  for (const id of Object.keys(panelNodes)) delete panelNodes[id];
  root.replaceChildren();
  root.style.gridTemplateColumns = `repeat(${config.grid.columns}, minmax(0, 1fr))`;
  root.style.gridTemplateRows = `repeat(${config.grid.rows}, minmax(0, 1fr))`;
  for (const p of layout) {
    const def = PANELS[p.id];
    if (!def) continue;
    const panel = el("section", "panel");
    panel.id = "panel-" + p.id;
    panel.dataset.panel = p.id;
    panel.style.gridArea = gridArea(p);
    const head = el("div", "panel-head");
    const title = el("span", "title", def.title);
    head.append(title, el("span", "sub", def.sub || ""));
    // the Details panel's tag button: shown while the selected row can have tags (built once, so it keeps focus)
    const tags = def.tags ? button("Edit tags", () => openTagSettings(view.selected), "small panel-action") : null;
    if (tags) {
      tags.title = "Choose this row's tags in Settings › Tags";
      tags.setAttribute("aria-label", "Edit the selected row's tags in Settings");
      tags.hidden = true;
      // Enter and Space press the button: they never reach the dashboard's keys (Enter would go to the message field)
      tags.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); });
      head.append(tags);
    }
    const body = el("div", "panel-body" + (def.text ? " text" : ""));
    body.dataset.panel = p.id;
    panel.append(head, body);
    root.append(panel);
    panelNodes[p.id] = { panel, title, body, table: null, tags };
    if (def.table) resized.observe(body);
  }
  if (!layout.length) {
    const empty = el("div", "layout-empty", "Every panel is hidden. Open Settings (⌘, or the ⚙ button) to edit the layout or reset it.");
    root.append(empty);
  }
}

// Keyed table: rows are moved and cells updated in place, so scrolling and text selection survive refreshes.
function drawTable(node, def, data) {
  if (!node.table) {
    const table = el("table");
    table.id = def.id;
    const head = el("tr");
    for (const [col, label, align] of data.columns) {
      const th = el("th", align === "right" ? "right" : "", label);
      th.dataset.col = col;
      head.append(th);
    }
    const thead = el("thead");
    thead.append(head);
    table.append(thead, el("tbody"));
    node.body.replaceChildren(table);
    node.table = { table, tbody: table.tBodies[0], rows: new Map(), cells: new Map(), empty: null, unused: [] };
  }
  const t = node.table;
  t.unused = data.unused || [];
  const seen = new Set();
  let previous = null;
  for (const row of data.rows) {
    seen.add(row.key);
    let tr = t.rows.get(row.key);
    if (!tr) {
      tr = el("tr");
      tr.dataset.key = row.key;
      for (const [col, , align] of data.columns) {
        const td = el("td", [align === "right" ? "right" : "", col === def.flex ? "flex" : "", col === "dot" ? "dot-cell" : ""].join(" ").trim());
        td.dataset.col = col;
        tr.append(td);
      }
      if (def.selectable) tr.addEventListener("click", () => select(row.key));
      t.rows.set(row.key, tr);
    }
    tr.classList.toggle("busy", !!row.busy);
    if (def.selectable) tr.classList.toggle("selected", row.key === view.selected);
    for (const td of tr.children) {
      const value = row.cells[td.dataset.col];
      const json = JSON.stringify(value);
      const id = row.key + "\u0000" + td.dataset.col;
      if (t.cells.get(id) !== json) {
        t.cells.set(id, json);
        if (value && value.bars) sparkline(td, value);
        else spans(td, value);
        if (td.classList.contains("flex")) td.title = td.textContent;
      }
    }
    const expected = previous ? previous.nextSibling : t.tbody.firstChild;
    if (tr !== expected) t.tbody.insertBefore(tr, expected);
    previous = tr;
  }
  for (const [key, tr] of t.rows) {
    if (!seen.has(key)) {
      tr.remove();
      t.rows.delete(key);
      for (const id of [...t.cells.keys()]) if (id.startsWith(key + "\u0000")) t.cells.delete(id);
    }
  }
  if (data.empty) {
    if (!t.empty) { t.empty = el("div", "empty"); node.body.append(t.empty); }
    t.empty.textContent = data.empty;
  } else if (t.empty) { t.empty.remove(); t.empty = null; }
  fitColumns(node, def);
}

/** Hides the columns turned off in Settings and those no row uses (Tags while nothing is tagged), then the
 *  least useful ones, in `drop` order, while the table is wider than its panel. */
function fitColumns(node, def) {
  const { table } = node.table;
  const off = new Set([...(config.settings.hidden_columns[node.panel.dataset.panel] || []), ...node.table.unused]);
  const setHidden = (col, hidden) => {
    for (const cell of table.querySelectorAll(`[data-col="${col}"]`)) cell.classList.toggle("hidden", hidden);
  };
  for (const th of table.tHead.rows[0].cells) setHidden(th.dataset.col, off.has(th.dataset.col));
  for (const col of def.drop || []) {
    if (off.has(col)) continue;
    if (table.scrollWidth <= node.body.clientWidth + 1) break;
    setHidden(col, true);
  }
}

function drawText(node, data) {
  const box = el("div");
  for (const line of data.lines) {
    const div = el("div");
    if (line.length) spans(div, line);
    else div.textContent = " ";
    box.append(div);
  }
  node.body.replaceChildren(box);
}

function drawFeed(node, data) {
  const box = el("div");
  const now = Date.now();
  for (const item of data.lines) {
    const line = el("div", "feed-line" + (item.fresh ? " fresh" : "") + (item.running ? " running" : ""));
    const mark = el("span", "mark");
    if (item.mark && COLOR_RE.test(item.mark)) mark.style.background = tint(item.mark);
    line.append(mark, el("span", "time", item.time), spans(el("span", "who"), item.who),
                spans(el("span", "what"), item.what), spans(el("span", "status"), item.status));
    box.append(line);
  }
  if (data.empty) box.append(el("div", "empty", data.empty));
  // keep fresh-line animations running across redraws: only replace when the lines change
  const signature = JSON.stringify(data.lines.map((l) => [l.key, l.status, l.mark]));
  if (node.signature !== signature || now - (node.drawn || 0) > 30000) {
    node.signature = signature;
    node.drawn = now;
    node.body.replaceChildren(box);
  }
}

function draw(s) {
  state = s;
  view.selected = s.selected;
  spans(document.getElementById("bar-counts"), s.header.counts);
  spans(document.getElementById("bar-window"), s.header.window);
  spans(document.getElementById("bar-today"), s.header.today);
  const codex = document.getElementById("bar-codex");
  spans(codex, s.header.codex || []);
  codex.hidden = !(s.header.codex || []).length;
  document.getElementById("bar-clock").textContent = new Date().toLocaleTimeString([], { hour12: false });
  const attention = document.getElementById("attention");
  document.getElementById("attention-count").textContent = s.attention ? String(s.attention) : "";
  attention.classList.toggle("active", view.attention);
  attention.title = view.attention ? "Showing only the rows that need you — show all (n)"
    : `${s.attention} row${s.attention === 1 ? "" : "s"} need${s.attention === 1 ? "s" : ""} you — show only those (n)`;
  drawAgentBar(s.agent);
  attention.classList.toggle("active", view.attention);
  attention.classList.toggle("alert", s.attention > 0);
  const note = document.getElementById("bar-note");            // only a warning takes a line of its own
  note.textContent = s.header.warning ? "⚠ " + s.header.warning : "";
  note.hidden = !s.header.warning;
  note.classList.toggle("warning", !!s.header.warning);
  for (const id of ["bar-window", "bar-today"]) document.getElementById(id).title = s.header.note;

  for (const [id, node] of Object.entries(panelNodes)) {
    const def = PANELS[id];
    const data = def.data(s);
    node.title.textContent = data.title || def.title;
    if (def.table) drawTable(node, def.table, data);
    else if (def.feed) drawFeed(node, data);
    else drawText(node, data);
    if (node.tags) node.tags.hidden = !data.taggable;
  }
  drawFields(s.fields);
  for (const n of s.notices) toast(n);
  s.notices = [];            // a redraw of this state (after a layout change) must not show them again
}

// ------------------------------------------------------------------ input fields
const message = () => document.getElementById("message");
const command = () => document.getElementById("command");

// One composer at the bottom, in two modes: Write to session (#message) and Terminall command (#command).
// Each mode keeps its own field, so both drafts survive switching; switching, or selecting another row,
// never sends, confirms or moves anything: what Enter (or the mode's button) does is decided by Python.
const composer = { mode: "session", fields: null };

function setInputMode(mode, focus = true) {
  composer.mode = mode;
  const box = document.getElementById("composer");
  box.classList.toggle("mode-session", mode === "session");
  box.classList.toggle("mode-command", mode === "command");
  document.getElementById("message-field").hidden = mode !== "session";
  document.getElementById("command-field").hidden = mode !== "command";
  for (const tab of box.querySelectorAll(".composer-mode")) {
    const on = tab.dataset.mode === mode;
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  if (mode !== "command") menu.close();
  if (composer.fields) drawFields(composer.fields);
  if (focus) (mode === "command" ? command() : message()).focus();
}

const focusMessage = () => setInputMode("session");
const focusCommand = () => setInputMode("command");

function drawFields(fields) {
  composer.fields = fields;
  const m = document.getElementById("message-field");
  m.querySelector(".field-title").textContent = fields.message;
  m.classList.toggle("pending", fields.messagePending);
  const c = document.getElementById("command-field");
  c.querySelector(".field-title").textContent = fields.command;
  c.classList.toggle("pending", fields.commandPending);

  // where a message goes: project · provider · destination (from Python, never guessed here)
  const target = document.getElementById("composer-target");
  const t = fields.target;
  target.replaceChildren();
  if (t) {
    if (t.project) target.append(el("span", "composer-project", t.project));
    target.append(el("span", "tl-provider p-" + String(t.provider || "").toLowerCase().replace(/\s+/g, "-"), t.provider || ""),
      el("span", "composer-dest", t.name + (t.tty ? ` (${t.tty})` : "") + (t.live ? "" : " · closed")));
  } else target.append(el("span", "muted", "No row selected"));

  const send = document.getElementById("message-action");
  send.textContent = fields.action || "Send";
  send.disabled = !fields.actionable;
  send.classList.toggle("pending", Boolean(fields.messagePending));
  const run = document.getElementById("command-action");
  run.textContent = fields.commandAction || "Run";
  run.classList.toggle("pending", Boolean(fields.commandPending));
  const note = document.getElementById("composer-note");
  const text = composer.mode === "command" ? fields.commandNote || "" : fields.note || fields.elsewhere || "";
  note.textContent = text;
  note.hidden = !text;
  note.classList.toggle("pending", composer.mode === "command" ? Boolean(fields.commandPending)
    : Boolean(fields.messagePending || fields.elsewhere));
}

function composerSetup() {
  const tabs = [...document.querySelectorAll(".composer-mode")];
  for (const tab of tabs) {
    tab.addEventListener("click", () => setInputMode(tab.dataset.mode));
    tab.addEventListener("keydown", (e) => {        // ←/→ between the modes; nothing else reaches the dashboard keys
      const i = tabs.indexOf(tab);
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      const to = tabs[(next + tabs.length) % tabs.length];
      setInputMode(to.dataset.mode, false);
      to.focus();
    });
  }
  // the buttons do what Enter in their field does
  document.getElementById("message-action").addEventListener("click", () => { message().focus(); sendMessage(); });
  document.getElementById("command-action").addEventListener("click", () => { command().focus(); runCommand(); });
  // Enter and Space on these buttons press them: the dashboard's own Enter (and other keys) aren't theirs
  for (const b of document.querySelectorAll("#composer button")) {
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); });
  }
}
composerSetup();

async function sendMessage() {
  const field = message();
  // text put in the field from the library goes only to the row it was checked for
  const problem = stagedProblem(lib.staged, field.value, view.selected);
  if (problem) { notify(problem, "warning", 6); return; }
  await sendFrom(field, view.selected, (key, text) => api.send(key, text));
  refresh();
}

async function runCommand() {
  const field = command();
  if (menu.open) { menu.pick(); return; }
  const text = field.value;
  field.value = "";
  await api.command(view.selected, text);
  refresh();
}

// Tab completion list for the command field
const menu = {
  open: false, items: [], active: 0,
  show(items) {
    this.items = items; this.active = 0; this.open = true;
    const box = document.getElementById("menu");
    box.querySelector(".menu-title").textContent = `${items.length} matches · ↑/↓ · Enter: pick · Esc: close`;
    const list = box.querySelector(".menu-list");
    list.replaceChildren(...items.map((item, i) => {
      const li = el("li", "", item.label);
      li.addEventListener("mousedown", (e) => { e.preventDefault(); this.active = i; this.pick(); });
      return li;
    }));
    box.hidden = false;
    this.highlight();
  },
  move(step) { if (!this.open) return; this.active = (this.active + step + this.items.length) % this.items.length; this.highlight(); },
  highlight() {
    const lis = document.querySelectorAll("#menu li");
    lis.forEach((li, i) => li.classList.toggle("active", i === this.active));
    if (lis[this.active]) lis[this.active].scrollIntoView({ block: "nearest" });
  },
  pick() { const item = this.items[this.active]; this.close(); if (item) fill(item.value); },
  close() { const was = this.open; this.open = false; document.getElementById("menu").hidden = true; return was; },
};

function fill(text) { const f = command(); f.value = text; f.setSelectionRange(text.length, text.length); }

async function completeCommand() {
  if (menu.open) { menu.move(1); return; }
  const items = await api.complete(view.selected, command().value);
  if (!items.length) return;
  if (items.length === 1) { fill(items[0].value); return; }
  const prefix = commonPrefix(items.map((i) => i.value));
  if (prefix.length > command().value.length) fill(prefix);
  menu.show(items);
}

function commonPrefix(list) {
  let p = list[0] || "";
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

// ------------------------------------------------------------------ notices
function toast(n) {
  // text that couldn't be sent goes back where it was written: a replies view's draft, or the message field
  if (n.origin) restoreReply(n.origin, n.restore);
  else if (n.restore && !message().value) message().value = n.restore;
  if (!n.message) return;
  const box = el("div", "toast " + (n.severity || ""));
  if (n.title) box.append(el("div", "toast-title", n.title));
  box.append(el("div", "", n.message));
  document.getElementById("toasts").append(box);
  setTimeout(() => box.remove(), Math.max(1.5, n.timeout || 4) * 1000);
}

function notify(message, severity = "information", timeout = 3) { toast({ message, severity, timeout }); }

/** A composer's textarea grows with its text up to a cap, then scrolls inside. */
function growField(area) {
  area.style.height = "auto";
  const fit = fitHeight(area.scrollHeight);
  area.style.height = fit.height + "px";
  area.style.overflowY = fit.scroll ? "auto" : "hidden";
}

// ------------------------------------------------------------------ Markdown, as DOM nodes
// A small subset (headings, lists, quotes, code blocks, tables, rules, **bold**, *italic*, `code`,
// links) built with textContent only, so a reply can't inject markup. Links are shown, never followed.

// No lookbehind: older WebKit can't parse it, and a parse error would blank the whole page. No
// __bold__ either: it would match across names like __init__.
const INLINE_RE = /(`+)([^`]+?)\1|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)[^)]*\)|(^|[^\w*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?!\w)/g;
const ITEM_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function inline(node, text) {
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const start = m.index + (m[6] || "").length;      // *italic* matches the character before it too
    if (start > last) node.append(text.slice(last, start));
    if (m[1]) node.append(el("code", "md-inline", m[2]));
    else if (m[3] !== undefined) node.append(inline(el("strong"), m[3]));
    else if (m[4] !== undefined) { const link = el("span", "md-link", m[4]); link.title = m[5]; node.append(link); }
    else node.append(inline(el("em"), m[7]));
    last = m.index + m[0].length;
  }
  if (last < text.length) node.append(text.slice(last));
  return node;
}

function markdown(target, source) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let para = [];
  const flush = () => { if (para.length) { target.append(inline(el("p"), para.join(" "))); para = []; } };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      flush();
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      target.append(el("pre", "md-code", code.join("\n")));
      i++;
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      target.append(inline(el("div", "md-h md-h" + Math.min(3, heading[1].length)), heading[2]));
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); target.append(el("hr")); i++; continue; }
    if (/^\s*>/.test(line)) {
      flush();
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ""));
      const box = el("blockquote");
      markdown(box, quote.join("\n"));
      target.append(box);
      continue;
    }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      flush();
      const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const table = el("table", "md-table");
      const head = el("tr");
      for (const c of cells(line)) head.append(inline(el("th"), c));
      table.append(head);
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) {
        const tr = el("tr");
        for (const c of cells(lines[i])) tr.append(inline(el("td"), c));
        table.append(tr);
      }
      target.append(table);
      continue;
    }
    const item = line.match(ITEM_RE);
    if (item) {
      flush();
      const ordered = /\d/.test(item[2]);
      const list = el(ordered ? "ol" : "ul", "md-list");
      if (ordered) list.start = parseInt(item[2], 10);
      for (; i < lines.length; i++) {
        const m = lines[i].match(ITEM_RE);
        if (m) {
          const li = inline(el("li"), m[3]);
          if (m[1].length >= 2) li.style.marginLeft = Math.min(4, Math.floor(m[1].length / 2)) * 1.4 + "em";
          if (/\d/.test(m[2]) !== ordered) li.style.listStyleType = ordered ? "disc" : "decimal";
          list.append(li);
        } else if (/^\s{2,}\S/.test(lines[i]) && list.lastChild) {
          list.lastChild.append(" ");
          inline(list.lastChild, lines[i].trim());
        } else break;
      }
      target.append(list);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return target;
}

// ------------------------------------------------------------------ replies and git changes views
const sheet = { mode: null, key: null, signature: "", allRepos: false, files: [], active: -1, full: false, wanted: null, run: 0 };
const sheetBody = () => document.getElementById("sheet-body");

function setSheetTitle(title, sub) {
  document.getElementById("sheet-title").textContent = title;
  document.getElementById("sheet-sub").textContent = sub;
}

function openSheet(mode, key = view.selected) {
  menu.close();
  sheet.mode = mode;
  sheet.key = key;
  sheet.signature = "";
  sheet.full = false;
  sheet.files = [];
  setSheetTitle("Loading…", "");
  sheetBody().replaceChildren(el("div", "empty", "Loading…"));
  document.getElementById("overlay").hidden = false;
  if (document.activeElement) document.activeElement.blur();
  sheetBody().focus();
}

function closeSheet() {
  if (sheet.mode === "replies") closeReplies();
  sheet.mode = null;
  sheet.files = [];
  sheet.wanted = null;
  document.getElementById("overlay").hidden = true;
  sheetBody().replaceChildren();
}

// The replies view of one session, with a composer docked under the history that sends to that session
// only. Its key is taken when y is pressed, before anything is awaited, so a row selected meanwhile never
// gets its history or its messages. A token tells this opening of the view from a later one (closing and
// opening the same session again), so a late answer is dropped. Unsent text is kept per session until the
// window closes; text that couldn't be sent comes back to the draft it was written in.
const reply = { token: 0, key: null, area: null, composer: null, drafts: new Map(), sent: new Map() };

async function showReplies() {
  const key = view.selected;
  const token = ++reply.token;
  const data = await api.replies(key);
  if (token !== reply.token || sheet.mode) return;        // another y, or another view opened meanwhile
  if (data.error) { notify(data.error, "information", 4); return; }
  openSheet("replies", key);
  reply.key = key;
  reply.token = token;
  mountReplies(data);
  drawReplies(data, true);
  updateReplyComposer(data.composer);
  sheetBody().querySelector(".replies-scroll").focus();    // arrows and page keys scroll the history; Tab reaches the reply
}

/** Called on every refresh while the replies view is open: redraws only what changed. */
async function reloadReplies() {
  const key = sheet.key, token = reply.token;
  const data = await api.replies(key);
  if (sheet.mode !== "replies" || sheet.key !== key || token !== reply.token) return;
  if (data.error) {                                        // gone from the list: the history and the draft stay
    updateReplyComposer({ target: reply.composer && reply.composer.target, action: "Unavailable", actionable: false,
                          pending: false, note: "This session is no longer listed, so nothing can be sent. Your text is kept." });
    return;
  }
  drawReplies(data, false);
  updateReplyComposer(data.composer);
}

function closeReplies() {
  if (reply.area && reply.key) reply.drafts.set(reply.key, reply.area.value);
  reply.area = null;
  reply.composer = null;
  reply.token++;                                           // anything still on its way belongs to a closed view
}

function mountReplies(data) {
  const scroll = el("div", "replies-scroll");
  scroll.tabIndex = -1;
  scroll.append(el("div", "replies"));
  const view = el("div", "replies-view");
  view.append(scroll, replyComposer(data));
  sheetBody().replaceChildren(view);
}

function drawReplies(data, toEnd) {
  const { composer: _, ...shown } = data;                  // the composer is updated on its own
  const signature = JSON.stringify(shown);
  if (signature === sheet.signature) return;
  sheet.signature = signature;
  const scroll = sheetBody().querySelector(".replies-scroll");
  if (!scroll) return;
  const atEnd = toEnd || scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 24;
  setSheetTitle(data.title, data.sub + " · Tab: reply · Esc: close");
  const box = el("div", "replies");
  for (const turn of data.turns) {
    const you = turn.role === "you";
    const item = el("article", "turn " + (you ? "you" : "claude"));
    item.append(el("div", "turn-head", (you ? "You" : "◆ " + (data.agent || "Claude")) + " · " + turn.time));
    const text = el("div", "turn-text");
    if (you) text.textContent = turn.text;
    else markdown(text, turn.text);
    item.append(text);
    box.append(item);
  }
  if (data.working) box.append(el("div", "turn-working", `… ${data.agent || "Claude"} is working — the reply will appear here as it arrives`));
  else if (!data.turns.length) box.append(el("div", "empty", "No replies in this session yet"));
  scroll.replaceChildren(box);
  if (atEnd) scroll.scrollTop = scroll.scrollHeight;
}

/** The composer under the history: built once per opening, so a refresh never touches the text, the
 *  cursor or an open Info section. */
function replyComposer(data) {
  const key = reply.key;
  const name = data.composer && data.composer.target ? data.composer.target.name : "this session";
  const box = el("div", "reply-composer");
  const area = el("textarea", "reply-text");
  area.rows = 1;
  area.spellcheck = true;
  area.placeholder = `Reply to ${name}`;
  area.setAttribute("aria-label", `Reply to ${name}`);
  area.value = reply.drafts.get(key) || "";
  const info = el("ul", "reply-info");
  info.id = "reply-info";
  info.hidden = true;
  info.append(
    el("li", "", `Sends to ${name}, the session whose replies are shown here, whichever row is selected on the dashboard.`),
    el("li", "", "Two steps, as in the message field: the text is typed into the session's input box, then sending again with an empty field submits it. Claude Code may submit a short message at once."),
    el("li", "", "Line breaks become spaces: the text is typed as one line."),
    el("li", "", "Before typing, terminALL checks that the session's agent owns its terminal and that no menu or prompt is open. Text already in the session's input box is cleared first, so your message goes out alone. Text waiting in the input box is submitted only within 2 minutes."),
    el("li", "", "Esc closes this view without sending anything. Unsent text is kept for this session until the window closes."));
  area.setAttribute("aria-describedby", info.id);
  const toggle = el("button", "btn reply-info-toggle", "Info ⓘ");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", info.id);
  toggle.title = "Where this goes and how it is sent";
  toggle.addEventListener("click", () => {
    info.hidden = !info.hidden;
    toggle.setAttribute("aria-expanded", String(!info.hidden));
  });
  const bar = el("div", "reply-composer-bar");
  const send = button("Type into session", () => sendReply(), "primary");
  send.classList.add("reply-send");
  bar.append(toggle, el("span", "reply-target"), el("span", "reply-hint muted", "Enter: new line · ⌘Enter: send"),
             el("span", "reply-note"), micButton(area), send);
  area.addEventListener("input", () => { growField(area); reply.drafts.set(key, area.value); });
  box.append(area, bar, info);
  reply.area = area;
  requestAnimationFrame(() => growField(area));
  return box;
}

/** The composer's bar from the bridge: where it sends, what its button does, and why it can't. */
function updateReplyComposer(c) {
  if (!c || !reply.area) return;
  reply.composer = c;
  const box = reply.area.closest(".reply-composer");
  const target = box.querySelector(".reply-target");
  target.replaceChildren();
  if (c.target) {
    target.append("→ ", el("b", "", c.target.name), ` · ${c.target.provider}${c.target.tty ? " · " + c.target.tty : ""}`);
  }
  box.querySelector(".reply-note").textContent = c.note || "";
  const send = box.querySelector(".reply-send");
  send.textContent = c.action;
  send.disabled = !c.actionable || sendReply.busy();
  box.classList.toggle("pending", Boolean(c.pending));
  box.classList.toggle("busy", Boolean(c.sending) || sendReply.busy());
}

const sendReply = oneAtATime(async () => {
  const area = reply.area, key = reply.key, c = reply.composer;
  if (!area || !key) return;
  if (c && !c.actionable) { if (c.note) notify(c.note, "warning", 5); return; }
  const text = area.value;
  if (!text.trim() && !(c && c.pending)) { notify("Write a reply first", "information", 2); area.focus(); return; }
  if (text.trim()) reply.sent.set(key, text);              // the original, line breaks and all, in case it comes back
  if (c) updateReplyComposer(c);                           // the button waits while this one is on its way
  let r;
  try {
    r = await sendFrom(area, key, (k, t) => api.reply(k, t));
  } catch (e) {
    notify("The reply couldn't be handed over — try again.", "warning", 5);
  }
  if (reply.area === area) {
    reply.drafts.set(key, area.value);                     // emptied only if it still held what was sent
    growField(area);
    const at = document.activeElement;                     // a button that went disabled drops the focus to
    if (!at || at === document.body || at.disabled) area.focus();   // the page, where the next "y" would close the view
  } else if (r && r.clear && clearAfter(text, reply.drafts.get(key))) {
    reply.drafts.delete(key);                              // the view closed meanwhile: its kept text was sent
  }
  refresh();                                               // the button (Submit), and the replies as they come
});

/** Text a reply couldn't send, back in that session's draft: the open view's field, or the kept draft. */
function restoreReply(key, restored) {
  if (!restored) return;
  const text = restoredText(reply.sent.get(key), restored);
  if (reply.area && reply.key === key) {
    reply.area.value = keepNewer(reply.area.value, text);
    reply.drafts.set(key, reply.area.value);
    growField(reply.area);
  } else {
    reply.drafts.set(key, keepNewer(reply.drafts.get(key), text));
  }
}

/** Tab and Shift+Tab inside a view: the focus goes round its own controls, never to the dashboard behind it. */
function cycleFocus(root, back) {
  const items = [...root.querySelectorAll(".replies-scroll, textarea, button, input, select")]
    .filter((x) => !x.disabled && x.offsetParent !== null);
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  const next = at < 0 ? (back ? items.length - 1 : 0) : (at + (back ? -1 : 1) + items.length) % items.length;
  items[next].focus();
}

// ------------------------------------------------------------------ answer view
// The question a Claude or Codex session shows on screen. Picking a choice takes two steps, like sending a
// message: the first Enter (or click) arms it, the second one answers. A Codex choice terminALL can't pick
// is shown greyed out with the reason and is never armed.
const ANSWER_HELP = "↑/↓ or 1–9: choose · Enter: pick · Enter again: answer · Esc: close";
const answer = { data: null, active: 0, armed: null, sent: false, sending: null, asks: 0 };

async function showQuestion() {
  const key = view.selected;                     // the row asked about, even if the selection moves meanwhile
  const ask = ++answer.asks, before = sheet.mode;
  const data = await api.question(key);
  if (ask !== answer.asks || sheet.mode !== before) return;   // a newer q, or a view opened or closed meanwhile
  if (data.error) { notify(data.error, "information", 6); return; }
  openSheet("question", key);
  Object.assign(answer, { data: null, armed: null, sent: false, sending: null });
  drawQuestion(data);
}

/** Called on every refresh while the answer view is open: redraws only when the question changed. */
async function reloadQuestion() {
  const key = sheet.key;
  const data = await api.question(key);
  if (sheet.mode !== "question" || sheet.key !== key) return;
  if (data.error) {
    if (!answer.sent) notify(data.error, "information", 4);
    closeSheet();
  } else if (!answer.data || data.fingerprint !== answer.data.fingerprint) drawQuestion(data);
}

function drawQuestion(data) {
  answer.data = data;
  answer.active = data.cursor;
  answer.armed = null;
  answer.sending = null;                           // a new question: it needs its own confirmation
  setSheetTitle(data.title, ANSWER_HELP);
  const box = el("div", "question");
  const context = el("div", "question-text");
  data.context.forEach((line, i) => {
    context.append(el("div", i === 0 || i === data.context.length - 1 ? "question-line strong" : "question-line", line));
  });
  const list = el("ol", "choices");
  data.rows.forEach((row, i) => {
    const li = el("li", row.available ? "choice" : "choice unavailable");
    li.append(el("span", "choice-title", row.title));
    if (!row.available) li.append(el("span", "choice-detail", `in its window (/focus): ${row.note}`));
    else if (row.detail) li.append(el("span", "choice-detail", row.detail));
    if (row.text && row.available) li.append(el("span", "choice-detail t-accent", "✎ with your text"));
    li.addEventListener("click", (e) => {
      if (e.detail > 1) return;                    // a double click must not arm and answer in one go
      selectChoice(i);
      pickChoice();
    });
    list.append(li);
  });
  const input = el("input", "choice-text");
  input.type = "text";
  input.placeholder = "Your answer — Enter, then Enter again to send";
  input.spellcheck = false;
  box.append(context, list, input, el("div", "question-status muted"));
  sheetBody().replaceChildren(box);
  selectChoice(answer.active);
}

function selectChoice(i) {
  const rows = answer.data.rows;
  answer.active = Math.max(0, Math.min(rows.length - 1, i));
  if (answer.armed && answer.armed.row !== answer.active) answer.armed = null;
  document.querySelectorAll(".choice").forEach((li, j) => li.classList.toggle("active", j === answer.active));
  const input = document.querySelector(".choice-text");
  const row = rows[answer.active];
  input.hidden = !(row.text && row.available);
  showAnswerStatus(row.available ? "" : unavailableText(row));
}

function unavailableText(row) {
  return `“${row.title}” can't be picked from terminALL: ${row.note}. /focus opens its window.`;
}

function showAnswerStatus(text) {
  const box = document.querySelector(".question-status");
  if (!box) return;
  box.textContent = text || (answer.armed ? `Enter again (or click) to answer “${answer.data.rows[answer.armed.row].title}”` : "");
}

async function pickChoice() {
  const key = sheet.key, data = answer.data, index = answer.active;   // what this answer is for, before any await
  const row = data.rows[index];
  const input = document.querySelector(".choice-text");
  const text = row.text && row.available ? input.value.trim() : "";
  if (row.available && row.text && !text) { input.focus(); showAnswerStatus("Type your answer first"); return; }
  const step = pickAnswer(answer, { row: index, text, fingerprint: data.fingerprint, available: row.available });
  answer.armed = step.armed;
  if (step.action === "unavailable") { showAnswerStatus(unavailableText(row)); return; }
  if (step.action === "sending") { showAnswerStatus("answering… (already sent)"); return; }
  if (step.action === "arm") { showAnswerStatus(); return; }
  answer.sending = data.fingerprint;
  showAnswerStatus("answering…");
  const result = await api.answer(key, data.fingerprint, index, text);
  if (result.error) notify(result.error, "warning", 7);
  if (sheet.mode !== "question" || sheet.key !== key || answer.data !== data) return;   // closed, or another question now
  if (result.error) { answer.sending = null; showAnswerStatus(""); answer.data = null; reloadQuestion(); return; }
  answer.sent = true;
  setTimeout(() => {                               // still open: the answer was refused or there is a next step
    if (answer.sending === data.fingerprint) answer.sending = null;
    if (answer.data === data) showAnswerStatus("");
  }, 3000);
  refresh();
}

function questionKey(e) {
  const typing = e.target.classList && e.target.classList.contains("choice-text");
  if (e.key === "Escape") { if (typing) sheetBody().focus(); else closeSheet(); return true; }
  if (e.key === "Enter") { pickChoice(); return true; }
  if (typing) return false;                          // the text field keeps its keys
  if (e.key === "Tab") return true;
  if (e.key === "ArrowDown") { selectChoice(answer.active + 1); return true; }
  if (e.key === "ArrowUp") { selectChoice(answer.active - 1); return true; }
  if (/^[1-9]$/.test(e.key) && Number(e.key) <= answer.data.rows.length) { selectChoice(Number(e.key) - 1); return true; }
  return false;
}

async function showChanges() {
  openSheet("changes");
  await loadChanges();
}

async function loadChanges() {
  const run = ++sheet.run;                          // a quick second t: only the newest list is drawn
  sheet.files = [];
  sheet.active = -1;
  setSheetTitle("Git changes · loading…", "");
  const data = await api.changes(sheet.key, sheet.allRepos);
  if (sheet.mode !== "changes" || run !== sheet.run) return;
  sheet.title = data.title;
  const list = el("div", "change-list");
  for (const group of data.groups) {
    list.append(spans(el("div", "change-repo"), group.label));
    for (const folder of group.folders) {
      list.append(el("div", "change-folder", folder.name));
      for (const file of folder.files) {
        const index = sheet.files.length;
        const row = spans(el("div", "change-file"), file.label);
        row.addEventListener("click", () => pickChange(index));
        row.addEventListener("dblclick", () => { if (!sheet.full) toggleFull(); });
        sheet.files.push({ id: file.id, row });
        list.append(row);
      }
    }
  }
  if (data.empty) list.append(el("div", "empty", data.empty));
  const pane = el("div", "change-view");
  pane.tabIndex = -1;
  const layout = el("div", "changes" + (sheet.full ? " full" : ""));
  layout.append(list, pane);
  sheetBody().replaceChildren(layout);
  drawChangesTitle();
  if (sheet.files.length) pickChange(0);
  pane.focus();
}

function drawChangesTitle(fileTitle) {
  if (sheet.full) setSheetTitle(fileTitle || sheet.fileTitle || "", "↑/↓ scroll · Enter/y/Esc: back to the list");
  else setSheetTitle(sheet.title || "", `↑/↓ file · Enter/y: full width · t: ${sheet.allRepos ? "selected only" : "all repos"} · Esc/d: close`);
}

async function pickChange(index) {
  if (index < 0 || index >= sheet.files.length) return;
  sheet.active = index;
  sheet.files.forEach((f, i) => f.row.classList.toggle("active", i === index));
  sheet.files[index].row.scrollIntoView({ block: "nearest" });
  const id = sheet.files[index].id;
  sheet.wanted = id;
  const data = await api.change(id);
  const pane = document.querySelector(".change-view");
  if (sheet.wanted !== id || !pane) return;
  drawChange(pane, data);
}

const DIFF_KINDS = new Set(["file", "meta", "path", "hunk", "add", "del", "note", "ctx", "plain", "src"]);

function drawChange(pane, data) {
  if (data.error) { pane.replaceChildren(el("div", "empty", data.error)); return; }
  sheet.fileTitle = data.title;
  const head = el("div", "change-head");
  for (const line of data.header) head.append(spans(el("div"), line));
  const parts = [head];
  if (data.note) parts.push(el("div", "change-note", data.note));
  const code = el("div", "diff");
  const rows = document.createDocumentFragment();
  for (const [kind, old, now, text] of data.lines) {
    const row = el("div", "dl k-" + (DIFF_KINDS.has(kind) ? kind : "plain"));
    row.append(el("span", "ln", old == null ? "" : String(old)), el("span", "ln", now == null ? "" : String(now)),
               el("span", "tx", text || " "));
    rows.append(row);
  }
  code.append(rows);
  parts.push(code);
  if (data.more) parts.push(el("div", "change-more", `… ${data.more} more lines`));
  pane.replaceChildren(...parts);
  pane.scrollTop = 0;
  if (sheet.full) drawChangesTitle(data.title);
}

function toggleFull() {
  if (sheet.active < 0) return;
  sheet.full = !sheet.full;
  document.querySelector(".changes").classList.toggle("full", sheet.full);
  drawChangesTitle();
  document.querySelector(".change-view").focus();
}

/** Keys while a view is open. Returns true when the key was used. */
function sheetKey(key, e) {
  if (sheet.mode === "timeline") return timelineKey(e);
  if (sheet.mode === "agent") return agentKey(e);
  if (sheet.mode === "library") return libraryKey(e);
  if (sheet.mode === "worktree") return worktreeKey(e);
  if (sheet.mode === "presets" || sheet.mode === "compare") {
    if (e.key === "Escape") { closeSheet(); return true; }
    return false;
  }
  if (sheet.mode === "question") return answer.data ? questionKey(e) : key === "Escape" && (closeSheet(), true);
  if (sheet.mode === "settings") {                 // form controls keep their keys
    if (key === "Escape") { closeSheet(); return true; }
    return false;
  }
  if (sheet.mode === "replies") {                  // typing in the reply never closes or scrolls the view
    const action = repliesKey(e, Boolean(e.target.closest && e.target.closest(".reply-composer")));
    if (action === "close") { closeSheet(); return true; }
    if (action === "tab") { cycleFocus(sheetBody(), e.shiftKey); return true; }
    return false;                                  // arrows and page keys scroll the history
  }
  if (key === "Tab") return true;                  // focus stays inside the view, not on the fields behind it
  if (key === "Escape") { if (sheet.full) toggleFull(); else closeSheet(); return true; }
  if (key === "Enter" || key === "y") { toggleFull(); return true; }
  if (key === "d") { closeSheet(); return true; }
  if (sheet.full) return false;
  if (key === "t") { sheet.allRepos = !sheet.allRepos; loadChanges(); return true; }
  if (key === "ArrowDown") { pickChange(sheet.active + 1); return true; }
  if (key === "ArrowUp") { pickChange(sheet.active - 1); return true; }
  return false;
}

// ------------------------------------------------------------------ view toggles
function toggleFiles() {
  view.filesAll = !view.filesAll;
  notify("Recently edited files: " + (view.filesAll ? "all" : "selected session only"), "information", 2);
  refresh();
}
function toggleFeed() {
  view.feedAll = !view.feedAll;
  notify("Live feed: " + (view.feedAll ? "all" : "selected session only"), "information", 2);
  refresh();
}
function toggleClosed() { view.includeClosed = !view.includeClosed; refresh(); }
function toggleAttention() {
  view.attention = !view.attention;
  notify(view.attention ? "Showing only the rows that need you (waiting for an answer or possibly stuck) · n: show all"
                        : "Showing every row", "information", 3);
  refresh();
}

// ------------------------------------------------------------------ command palette
// Jumps to a project, a Claude or Codex session or a terminal, or runs an action. Choosing an item
// never acts on a terminal by itself: actions that do (/close, /interrupt…) are put in the command
// field, where Enter (and /close's confirmation) work as always.
const KIND_LABEL = { project: "Project", claude: "Claude", codex: "Codex", terminal: "Terminal", action: "Action" };
const palette = { open: false, items: [], ranked: [], active: 0 };

function paletteActions() {
  const prefill = (text) => () => { focusCommand(); fill(text); };
  return [
    ["Needs attention: " + (view.attention ? "show every row" : "only the rows that need you"), "waiting for an answer or possibly stuck", "n", toggleAttention],
    ["Timeline of the selected row", "prompts, replies, tool activity and errors", "l", () => showTimeline(false)],
    ["General Agent Chat", "one request → a reviewed prompt per project, sent to its session", "g", () => showAgent()],
    ["Library of prompts and commands", "fill in, preview, then send with the usual two Enters", "s", () => showLibrary()],
    ["Project presets", "open a set of windows (and a layout) in one go", "p", () => showPresets()],
    ["Compare with another session", "replies and git changes side by side", "c", () => showCompare()],
    ["Create worktree and open session", "a new branch and folder from the selected row's checkout, with a terminal, Claude Code or Codex in it", "", () => showWorktree()],
    ["Timeline of every session", "search the whole history window", "", () => showTimeline(true)],
    ["Failed tools in the timeline", "every session's recorded tool failures", "", () => showTimeline(true, "is:error")],
    ["Replies of the selected session", "the last messages, rendered", "y", () => showReplies()],
    ["Answer the selected session's question", "Claude Code and Codex questions", "q", () => showQuestion()],
    ["Tags of the selected row", "choose its roles, such as release or developer — in Settings", "", () => openTagSettings(view.selected)],
    ["Manage tags", "create, rename and delete tags — in Settings", "", () => { setSettingsTab("tags"); openSettings(); }],
    ["Git changes", "uncommitted changes and edited files", "d", () => showChanges()],
    ["Write to the selected row", "message field: Enter, then Enter again", "i", () => focusMessage()],
    [view.includeClosed ? "Hide closed sessions" : "Show closed sessions", "", "a", toggleClosed],
    ["Recently edited files: all / selected", "", "t", toggleFiles],
    ["Live feed: all / selected", "", "f", toggleFeed],
    ["Settings", "layout, columns, appearance, tags, notifications, alerts", "⌘,", () => openSettings()],
    ["Keyboard shortcuts", "every key, by where it works — in Settings", "", () => { setSettingsTab("shortcuts"); openSettings(); }],
    ["/focus", "bring the selected row's Terminal window to the front — fills the command field", "", prefill("/focus")],
    ["/interrupt", "send Ctrl+C to the selected row — fills the command field", "", prefill("/interrupt")],
    ["/close", "close the selected row's window (asks to confirm) — fills the command field", "", prefill("/close")],
    ["/create claude-session", "start claude in a new window — fills the command field", "", prefill("/create claude-session ")],
    ["/create terminal-session", "open a new Terminal window — fills the command field", "", prefill("/create terminal-session ")],
    ["/restart", "restart terminALL — fills the command field", "", prefill("/restart")],
    ["/help", "list the commands", "", prefill("/help")],
  ].map(([label, sub, key, run]) => ({ kind: "action", label, sub, shortcut: key, run, live: true }));
}

async function togglePalette() {
  if (palette.open) { closePalette(); return; }
  menu.close();
  // open at once (keys typed meanwhile go to the palette, not to the dashboard), then add the rows
  palette.items = paletteActions();
  palette.active = 0;
  palette.open = true;
  document.getElementById("palette").hidden = false;
  const input = document.getElementById("palette-input");
  input.value = "";
  input.focus();
  drawPalette();
  const items = await api.palette();
  if (!palette.open) return;
  // without a query: what needs you first, then projects, open sessions and terminals, closed ones, actions
  const weight = (x) => (x.attention ? 0 : x.kind === "project" ? 1 : x.live ? 2 : 3);
  palette.items = [...items].sort((a, b) => weight(a) - weight(b)).concat(paletteActions());
  drawPalette();
}

function closePalette() {
  palette.open = false;
  document.getElementById("palette").hidden = true;
  document.getElementById("palette-input").blur();
}

function drawPalette() {
  const query = document.getElementById("palette-input").value;
  palette.ranked = rank(query, palette.items, (x) => x.label, (x) => [x.sub || "", KIND_LABEL[x.kind] || ""]);
  palette.active = Math.min(palette.active, Math.max(0, palette.ranked.length - 1));
  const list = document.getElementById("palette-list");
  list.replaceChildren(...palette.ranked.map(({ item, positions }, i) => {
    const li = el("li", "palette-item" + (i === palette.active ? " active" : "") + (item.live ? "" : " closed"));
    li.setAttribute("role", "option");
    li.append(el("span", "palette-kind kind-" + item.kind, KIND_LABEL[item.kind] || item.kind));
    const label = el("span", "palette-label");
    highlight(label, item.label, positions);
    li.append(label);
    if (item.sub) li.append(el("span", "palette-sub", item.sub));
    const flags = [item.attention ? "◆ needs you" : "", item.pending ? "↵ send waiting" : "", item.live ? "" : "closed"].filter(Boolean);
    if (flags.length) li.append(el("span", "palette-flag", flags.join(" · ")));
    if (item.shortcut) li.append(el("kbd", "", item.shortcut));
    li.addEventListener("mousedown", (e) => { e.preventDefault(); palette.active = i; choosePalette(); });
    return li;
  }));
  if (!palette.ranked.length) list.append(el("li", "palette-empty", "Nothing matches — try fewer letters"));
  const active = list.querySelector(".active");
  if (active) active.scrollIntoView({ block: "nearest" });
}

/** The label with the matched characters marked, built from text nodes only. */
function highlight(target, text, positions) {
  const marked = new Set(positions);
  let run = "", inMark = false;
  const flush = () => { if (run) target.append(inMark ? el("mark", "", run) : document.createTextNode(run)); run = ""; };
  [...text].forEach((ch, i) => {
    const m = marked.has(i);
    if (m !== inMark) { flush(); inMark = m; }
    run += ch;
  });
  flush();
}

function paletteKey(e) {
  // the palette's keys stop here: Enter mustn't also focus the message field, nor Esc cancel a pending send
  if (["ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"].includes(e.key)) e.stopPropagation();
  if (e.key === "Tab") { e.preventDefault(); return; }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const n = palette.ranked.length;
    if (n) palette.active = (palette.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    drawPalette();
  } else if (e.key === "Enter") {
    e.preventDefault();
    choosePalette();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closePalette();
  }
}

function choosePalette() {
  const chosen = palette.ranked[palette.active];
  if (!chosen) return;
  const item = chosen.item;
  closePalette();
  if (item.kind === "action") { item.run(); return; }
  if (sheet.mode) closeSheet();
  if (!item.live && !view.includeClosed) view.includeClosed = true;
  if (view.attention && !item.attention && !item.pending) {
    view.attention = false;
    notify("Needs attention filter turned off to show " + item.label, "information", 3);
  }
  select(item.key);
  notify("→ " + (item.kind === "project" ? `${item.label} (its first row)` : item.label), "information", 2);
}

// ------------------------------------------------------------------ library
// Saved prompts (for Claude Code and Codex rows) and commands (for terminal rows). Using one only fills
// the message field; the usual two Enters send it.
const lib = { entries: [], active: 0, query: "", editing: null, values: {} };

async function showLibrary(selectId) {
  if (palette.open) closePalette();
  openSheet("library");
  const data = await api.library_view();
  lib.entries = data.entries;
  lib.saved = data.saved;
  lib.projects = data.projects || [];
  lib.agent = data.agent;
  lib.active = 0; lib.query = ""; lib.editing = null; lib.values = {};
  if (typeof selectId === "string") lib.active = Math.max(0, libraryRanked().findIndex((x) => x.id === selectId));
  drawLibrary(true);
  if (typeof selectId === "string") {               // opened to fill in its parameters: start with the first one
    const first = sheetBody().querySelector(".lib-param");
    if (first) first.focus();
  }
}

function libraryRanked() {
  return rank(lib.query, lib.entries, (x) => x.name, (x) => [x.description || "", x.text, x.kind], 200).map((r) => r.item);
}

function drawLibrary(focusSearch = false) {
  const target = (state && state.sessions.rows.find((r) => r.key === view.selected)) || null;
  const targetName = target ? target.cells.name.map((x) => x[0]).join("") : "nothing selected";
  setSheetTitle("Library", `${lib.saved ? "" : "demo: changes last until the window closes · "}↑/↓ choose · Enter: put in the message field · Esc: close`);
  let box = sheetBody().querySelector(".library");
  if (!box) {                                         // built once, so typing in the search field isn't disturbed
    box = el("div", "library");
    const left = el("div", "lib-list");
    const search = el("input", "lib-search");
    search.placeholder = "Search prompts and commands…";
    search.addEventListener("input", () => { lib.query = search.value; lib.active = 0; lib.values = {}; drawLibrary(); });
    left.append(search, button("+ New entry", () => { lib.editing = { name: "", kind: "prompt", text: "", description: "" }; drawLibrary(); }, "small"), el("ul"));
    box.append(left, el("div", "lib-detail"));
    sheetBody().replaceChildren(box);
  }
  const search = box.querySelector(".lib-search");
  if (search.value !== lib.query) search.value = lib.query;
  const ranked = libraryRanked();
  lib.active = Math.min(lib.active, Math.max(0, ranked.length - 1));
  const ul = box.querySelector(".lib-list ul");
  ul.replaceChildren();
  ranked.forEach((x, i) => {
    const li = el("li", "lib-item" + (i === lib.active && !lib.editing ? " active" : ""));
    li.append(el("span", "palette-kind kind-" + (x.kind === "command" ? "terminal" : "claude"), x.kind), el("span", "", x.name));
    li.addEventListener("click", () => { lib.active = i; lib.editing = null; lib.values = {}; drawLibrary(); });
    ul.append(li);
  });
  if (!ranked.length) ul.append(el("li", "empty", "Nothing matches"));
  const right = box.querySelector(".lib-detail");
  right.replaceChildren();
  if (lib.editing) libraryEditor(right);
  else if (ranked[lib.active]) libraryEntry(right, ranked[lib.active], targetName);
  if (focusSearch) search.focus();
}

const AGENT_NAMES = { claude: "Claude", codex: "Codex", any: "Any agent" };

/** A chain template: its steps, its parameters, a project, and one button that makes the cards. */
function libraryChain(pane, entry) {
  pane.append(el("h3", "", entry.name), el("div", "muted", "Chain — fresh task cards in General Agent Chat"
    + (entry.description ? " · " + entry.description : "")));
  const ol = el("ol", "agent-chain-steps");
  entry.steps.forEach((s, i) => {
    const li = el("li");
    li.append(el("b", "", AGENT_NAMES[s.agent] + ": "), el("span", "", s.text),
      el("span", "muted", s.after >= 0 && s.after !== i - 1 ? ` (gets step ${s.after + 1}'s answer)` : s.after >= 0 ? " (gets the previous step's answer)" : ""));
    ol.append(li);
  });
  pane.append(ol);
  const form = el("div", "lib-params");
  for (const p of entry.params) {
    const input = el("input", "agent-input lib-param");
    input.placeholder = p.default ? `default: ${p.default}` : "required";
    input.value = lib.values[p.name] || "";
    input.addEventListener("input", () => { lib.values[p.name] = input.value; });
    form.append(setting(p.name, input));
  }
  if (entry.params.length) pane.append(el("div", "agent-label", "Parameters"), form);
  const project = el("select", "agent-select");
  for (const p of lib.projects) { const o = el("option", "", p.label); o.value = p.root; project.append(o); }
  pane.append(setting("Project", project));
  if (!lib.projects.length) pane.append(el("div", "muted", "No project is open — open a session in one first."));
  pane.append(el("div", "muted", "Each step goes to an open session of its agent in that project; one that has none waits for you to choose. "
    + "The cards start unapproved, and nothing is sent until you approve the chain and its steps."));
  const actions = el("div", "agent-actions");
  const make = button("Make the chain's cards", async () => {
    if (!lib.agent) { notify("Turn on General Agent Chat in Settings › Agent first", "warning", 5); return; }
    const r = await api.library_launch_chain(entry.id, lib.values, project.value);
    if (r.error) { notify(r.error, "warning", 6); return; }
    closeSheet();
    notify(`${r.cards} task cards made — review them, then approve the chain`, "information", 4);
    showAgent();
  }, "primary");
  make.disabled = !lib.projects.length;
  actions.append(make,
    button("Edit", () => { lib.editing = { ...entry, steps: entry.steps.map((x) => ({ ...x })) }; drawLibrary(); }, "small"),
    button("Duplicate", () => { lib.editing = { ...entry, id: undefined, name: entry.name + " (copy)", steps: entry.steps.map((x) => ({ ...x })) }; drawLibrary(); }, "small"),
    button("Delete", async () => { const r = await api.library_delete(entry.id); if (r.error) notify(r.error, "warning", 5); await reloadLibrary(); }, "small"));
  pane.append(actions);
}

function libraryEntry(pane, entry, targetName) {
  if (entry.kind === "chain") { libraryChain(pane, entry); return; }
  pane.append(el("h3", "", entry.name), el("div", "muted", (entry.kind === "prompt" ? "Prompt — for a Claude Code or Codex session" : "Command — for a terminal") + (entry.description ? " · " + entry.description : "")));
  pane.append(el("pre", "agent-prompt", entry.text));
  const form = el("div", "lib-params");
  for (const p of entry.params) {
    const input = el("input", "agent-input lib-param");
    input.placeholder = p.default ? `default: ${p.default}` : "required";
    input.value = lib.values[p.name] || "";
    input.addEventListener("input", () => { lib.values[p.name] = input.value; drawPreview(); });
    form.append(setting(p.name, input));
  }
  if (entry.params.length) pane.append(el("div", "agent-label", "Parameters"), form);
  const preview = el("pre", "agent-prompt lib-preview");
  const note = el("div", "muted lib-target");
  pane.append(el("div", "agent-label", "Exactly what goes into the message field"), preview, note);
  let previewRun = 0;
  const drawPreview = async () => {                    // made by the same code that stages it, so it is exact
    const run = ++previewRun;
    const r = await api.library_preview(entry.id, lib.values);
    if (run !== previewRun) return;
    preview.textContent = r.text || "";
    note.textContent = (r.missing && r.missing.length ? `Still needs: ${r.missing.join(", ")}. ` : "")
      + `Goes to the selected row: ${targetName}. Enter in the message field, then Enter again, sends it.`;
  };
  drawPreview();
  const actions = el("div", "agent-actions");
  actions.append(button("Put in the message field", () => stageEntry(entry), "primary"),
    button("Edit", () => { lib.editing = { ...entry }; drawLibrary(); }, "small"),
    button("Duplicate", () => { lib.editing = { ...entry, id: undefined, name: entry.name + " (copy)" }; drawLibrary(); }, "small"),
    button("Delete", async () => { const r = await api.library_delete(entry.id); if (r.error) notify(r.error, "warning", 5); await reloadLibrary(); }, "small"));
  pane.append(actions);
}

async function stageEntry(entry) {
  const values = lib.values;
  const r = await stageFor(view.selected, (key) => api.library_stage(entry.id, values, key));
  if (r.error) { notify(r.error, "warning", 6); return; }
  closeSheet();
  const field = message();
  const replaced = field.value.trim() && field.value !== r.text;
  field.value = r.text;
  focusMessage();
  lib.staged = { key: r.key, text: r.text, target: r.target };
  const moved = view.selected !== r.key;            // another row was selected while it was being checked
  notify(moved ? `In the message field for ${r.target}, but another row is selected now — select ${r.target} again to send it`
    : `In the message field for ${r.target} — Enter, then Enter again, sends it`
    + (replaced ? " (it replaced the text that was there)" : ""), moved || replaced ? "warning" : "information", moved ? 7 : 5);
}

function libraryEditor(pane) {
  const e = lib.editing;
  const name = el("input", "agent-input"); name.value = e.name;
  const kind = el("select", "agent-select");
  for (const [v, label] of [["prompt", "Prompt (Claude Code / Codex)"], ["command", "Command (terminal)"], ["chain", "Chain (General Agent Chat)"]]) {
    const o = el("option", "", label); o.value = v; o.selected = v === e.kind; kind.append(o);
  }
  kind.addEventListener("change", () => {
    e.kind = kind.value; e.name = name.value; e.description = description.value; e.text = text.value;
    if (e.kind === "chain" && !(e.steps && e.steps.length)) e.steps = [{ agent: "codex", text: "", after: -1 }, { agent: "claude", text: "", after: 0 }];
    drawLibrary();
  });
  const description = el("input", "agent-input"); description.value = e.description || "";
  const text = el("textarea", "agent-input"); text.rows = 6; text.value = e.text;
  pane.append(el("h3", "", e.id ? "Edit entry" : "New entry"), setting("Name", name), setting("Kind", kind), setting("Description", description));
  if (e.kind === "chain") {
    pane.append(el("div", "agent-label", "Steps, in order — {{name}} adds a parameter; each step gets the previous step's answer"));
    e.steps.forEach((step, i) => {
      const row = el("div", "lib-step");
      const agentPick = el("select", "agent-select");
      for (const a of ["codex", "claude", "any"]) { const o = el("option", "", AGENT_NAMES[a]); o.value = a; o.selected = a === step.agent; agentPick.append(o); }
      agentPick.addEventListener("change", () => { step.agent = agentPick.value; });
      const stepText = el("textarea", "agent-input"); stepText.rows = 2; stepText.value = step.text; stepText.maxLength = 600;
      stepText.addEventListener("input", () => { step.text = stepText.value; });
      const remove = button("Remove", () => { e.steps.splice(i, 1); e.steps.forEach((x, j) => { x.after = j - 1; }); drawLibrary(); }, "small");
      remove.disabled = e.steps.length <= 2;
      row.append(el("span", "agent-step", `Step ${i + 1}`), agentPick, stepText, remove);
      pane.append(row);
    });
    const add = button("+ Add a step", () => { e.steps.push({ agent: "claude", text: "", after: e.steps.length - 1 }); drawLibrary(); }, "small");
    add.disabled = e.steps.length >= 8;
    pane.append(add);
  } else {
    pane.append(el("div", "agent-label", "Text — {{name}} or {{name:default}} adds a parameter; it is sent as one line"), text);
  }
  const actions = el("div", "agent-actions");
  actions.append(button("Save", async () => {
    const r = await api.library_save({ id: e.id, name: name.value, kind: kind.value, description: description.value, text: text.value,
      steps: kind.value === "chain" ? e.steps : [] });
    if (r.error) { notify(r.error, "warning", 6); if (!r.id) return; }
    lib.editing = null;
    await reloadLibrary(r.id);
  }, "primary"), button("Cancel", () => { lib.editing = null; drawLibrary(); }, "small"));
  pane.append(actions);
  name.focus();
}

async function reloadLibrary(selectId) {
  const data = await api.library_view();
  lib.entries = data.entries;
  lib.projects = data.projects || [];
  lib.agent = data.agent;
  if (selectId) { lib.query = ""; lib.active = Math.max(0, libraryRanked().findIndex((x) => x.id === selectId)); }
  drawLibrary();
}

function libraryKey(e) {
  if (e.key === "Escape") { if (lib.editing) { lib.editing = null; drawLibrary(); } else closeSheet(); return true; }
  if (lib.editing || !e.target.classList.contains("lib-search")) return false;     // forms keep their keys
  const ranked = libraryRanked();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    lib.active = Math.max(0, Math.min(ranked.length - 1, lib.active + (e.key === "ArrowDown" ? 1 : -1)));
    lib.values = {};
    drawLibrary();
    return true;
  }
  if (e.key === "Enter" && ranked[lib.active]) {
    const entry = ranked[lib.active];
    const missing = entry.params.filter((p) => !p.default && !lib.values[p.name]);
    if (entry.kind === "chain" || missing.length) { const first = document.querySelector(".lib-param, .lib-detail select"); if (first) first.focus(); }
    else stageEntry(entry);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ project presets
const pre = { data: null, active: 0, results: {} };

async function showPresets() {
  if (palette.open) closePalette();
  openSheet("presets");
  pre.results = {};
  await reloadPresets();
}

async function reloadPresets() {
  pre.data = await api.presets_view();
  pre.active = Math.min(pre.active, Math.max(0, pre.data.presets.length - 1));
  drawPresets();
}

function drawPresets() {
  setSheetTitle("Project presets", (pre.data.saved ? "" : "demo: changes last until the window closes · ") + "Esc: close");
  const box = el("div", "library");
  const left = el("div", "lib-list");
  const name = el("input", "agent-input"); name.placeholder = "Name for what is open now";
  const withLayout = el("input"); withLayout.type = "checkbox"; withLayout.checked = true;
  const layoutLabel = el("label", "muted"); layoutLabel.append(withLayout, " with the current layout");
  left.append(name, layoutLabel, button("Save what is open as a preset", async () => {
    const r = await api.preset_from_current(name.value, withLayout.checked);
    if (r.error) notify(r.error, "warning", 5);
    await reloadPresets();
  }, "small"));
  const ul = el("ul");
  pre.data.presets.forEach((p, i) => {
    const li = el("li", "lib-item" + (i === pre.active ? " active" : ""), p.name);
    li.addEventListener("click", () => { pre.active = i; drawPresets(); });
    ul.append(li);
  });
  if (!pre.data.presets.length) ul.append(el("li", "empty", "No presets yet"));
  left.append(ul);
  const right = el("div", "lib-detail");
  const p = pre.data.presets[pre.active];
  if (p) {
    right.append(el("h3", "", p.name));
    const results = pre.results[p.id];
    const rows = results || pre.data.plans[p.id] || [];
    right.append(el("div", "agent-label", results ? "What happened"
      : "What opening it would do (checked again when you open it: a window that closed since is opened anew)"));
    const table = el("div", "preset-plan");
    for (const r of rows) {
      const line = el("div", "preset-row " + (r.result || r.action));
      const status = r.result ? { reused: "reused", opened: "opened", failed: "failed", skipped: "skipped" }[r.result]
                              : { reuse: "reuse", open: "open new", skip: "skip" }[r.action];
      line.append(el("span", "preset-action", status), el("span", "tl-provider p-" + (r.kind === "terminal" ? "terminal" : r.kind), r.kindLabel),
        el("span", "preset-folder", r.folder), el("span", "muted", (r.title ? r.title + " · " : "") + r.why));
      table.append(line);
    }
    right.append(table);
    const layout = el("input"); layout.type = "checkbox"; layout.checked = false; layout.disabled = !p.layout;
    const layoutRow = el("label", "muted"); layoutRow.append(layout, p.layout ? " also switch to its layout" : " (no layout saved with it)");
    const actions = el("div", "agent-actions");
    actions.append(button("Open", async (ev) => {
      ev.target.disabled = true;
      const r = await api.preset_open(p.id, layout.checked);
      if (r.error) { notify(r.error, "warning", 5); ev.target.disabled = false; return; }
      pre.results[p.id] = r.results;
      if (r.layout) { config = await api.settings(); applyLayout(); }
      const opened = r.results.filter((x) => x.result === "opened").length;
      const failed = r.results.filter((x) => x.result === "failed").length;
      notify(`${p.name}: ${opened} opened, ${r.results.filter((x) => x.result === "reused").length} reused` + (failed ? `, ${failed} failed` : ""), failed ? "warning" : "information", 5);
      drawPresets();
    }, "primary"), button("Delete", async () => { await api.preset_delete(p.id); await reloadPresets(); }, "small"));
    right.append(layoutRow, actions);
  }
  box.append(left, right);
  sheetBody().replaceChildren(box);
}

// ------------------------------------------------------------------ side-by-side comparison
const cmp = { left: null, right: null, tab: "replies", run: 0 };

async function showCompare() {
  if (palette.open) closePalette();
  const sessions = (state ? state.sessions.rows : []).filter((r) => !r.key.startsWith("term:"));
  if (!sessions.length) { notify("Select a Claude Code or Codex session to compare", "information", 3); return; }
  cmp.left = sessions.some((r) => r.key === view.selected) ? view.selected : sessions[0].key;
  cmp.right = (sessions.find((r) => r.key !== cmp.left) || sessions[0]).key;
  openSheet("compare");
  await drawCompare();
}

async function drawCompare() {
  const run = ++cmp.run;
  const rows = (state ? state.sessions.rows : []).filter((r) => !r.key.startsWith("term:"));
  const nameOf = (r) => r.cells.name.map((x) => x[0]).join("") + " · " + r.cells.kind.map((x) => x[0]).join("");
  setSheetTitle("Compare", "Esc: close");
  const head = el("div", "cmp-head");
  for (const side of ["left", "right"]) {
    const select = el("select", "agent-select");
    for (const r of rows) { const o = el("option", "", nameOf(r)); o.value = r.key; o.selected = r.key === cmp[side]; select.append(o); }
    select.addEventListener("change", () => { cmp[side] = select.value; drawCompare(); });
    head.append(select);
  }
  const tabs = el("span", "segmented");
  for (const [id, label] of [["replies", "Replies"], ["changes", "Git changes"]]) {
    tabs.append(button(label, () => { cmp.tab = id; drawCompare(); }, "small" + (cmp.tab === id ? " active" : "")));
  }
  head.append(tabs);
  const cols = el("div", "cmp-cols");
  const box = el("div", "compare");
  box.append(head, cols);
  sheetBody().replaceChildren(box);
  if (cmp.tab === "replies") {
    const data = await api.compare_replies(cmp.left, cmp.right);
    if (run !== cmp.run) return;
    for (const side of ["left", "right"]) {
      const col = el("div", "cmp-col replies");
      const d = data[side];
      if (!d) { col.append(el("div", "empty", "No replies view for this row")); cols.append(col); continue; }
      col.append(el("div", "agent-label", d.title));
      for (const turn of d.turns.slice(-6)) {
        const you = turn.role === "you";
        const item = el("article", "turn " + (you ? "you" : "claude"));
        item.append(el("div", "turn-head", (you ? "You" : "◆ " + (d.agent || "Claude")) + " · " + turn.time));
        const text = el("div", "turn-text");
        if (you) text.textContent = turn.text; else markdown(text, turn.text);
        item.append(text);
        col.append(item);
      }
      if (!d.turns.length) col.append(el("div", "empty", "No replies yet"));
      cols.append(col);
    }
  } else {
    const data = await api.compare_changes(cmp.left, cmp.right);
    if (run !== cmp.run) return;
    for (const side of ["left", "right"]) {
      const col = el("div", "cmp-col");
      const d = data[side];
      col.append(el("div", "agent-label", d.title));
      const pane = el("div", "change-view cmp-diff");
      for (const group of d.groups) {
        col.append(spans(el("div", "change-repo"), group.label));
        for (const folder of group.folders) {
          col.append(el("div", "change-folder", folder.name));
          for (const file of folder.files) {
            const row = spans(el("div", "change-file"), file.label);
            row.addEventListener("click", async () => {
              col.querySelectorAll(".change-file").forEach((x) => x.classList.toggle("active", x === row));
              drawChange(pane, await api.change(file.id));
            });
            col.append(row);
          }
        }
      }
      if (d.empty) col.append(el("div", "empty", d.empty));
      col.append(pane);
      cols.append(col);
    }
  }
}

// ------------------------------------------------------------------ keyboard shortcuts
// Every key the window listens to, by where it works. Shown in Settings › Keyboard shortcuts (the
// dashboard itself doesn't list them); keep it in step with the key handlers below.
const SHORTCUTS = [
  ["Dashboard", "With no field or view open.", [
    ["↑ / ↓", "Select a row"], ["i or Enter", "Write to the selected row"], ["/", "Terminall command"],
    ["⌘K", "Command palette: projects, sessions, terminals and actions"], ["y", "Replies of the selected session"],
    ["q", "Answer the selected session's question"], ["d", "Git diff"], ["l", "Timeline of the selected row"],
    ["n", "Needs attention: only the rows waiting for you or possibly stuck"], ["g", "General Agent Chat"],
    ["s", "Library of prompts and commands"], ["p", "Project presets"], ["c", "Compare two sessions"],
    ["t", "Recently edited files: all or the selected row's"], ["f", "Live feed: all or the selected row's"],
    ["a", "Show or hide closed sessions"], [", or ⌘,", "Settings"], ["Esc", "Back: cancel a pending send or /close"],
  ]],
  ["Composer", "The field at the bottom, in either mode.", [
    ["Enter", "Write to session: type the text into it · Terminall command: run it"],
    ["Enter on an empty field", "Submit the text waiting in the session, run the confirmed terminal command, or confirm /close"],
    ["Tab", "Complete a command; again (or ↓ / ↑) moves through the list, Enter picks without running"],
    ["← / →", "On the mode tabs: switch between Write to session and Terminall command"],
    ["Esc", "Leave the field (and cancel what waits for a second Enter)"],
  ]],
  ["General Agent Chat", "While the chat is open.", [
    ["⌘Enter", "Draft the request into task cards (nothing is sent)"], ["Enter", "New line in the request"],
    ["← / → · Home / End", "On the Ongoing and Completed tabs: switch tabs"], ["Esc", "Close the chat"],
  ]],
  ["Lists and pickers", "Command palette and Project.", [
    ["↑ / ↓", "Choose"], ["Enter", "Pick (it only fills a field: nothing is sent)"], ["Esc", "Close and go back to the field"],
  ]],
  ["Views", "Replies, timeline, git diff, Library and the other views.", [
    ["Esc", "Close the view"], ["Enter or y", "In the git diff: show the whole diff, and back"],
  ]],
  ["Voice input", "Anywhere in the window. The words go where the cursor was, for you to edit and send.", [
    ["⌃⇧V", "Press to start listening and again to stop, or hold it while you talk (Settings › Voice)"],
    ["Esc", "While listening: cancel and drop what was heard"],
  ]],
];

function shortcutSettings(page) {
  for (const [title, about, keys] of SHORTCUTS) {
    const list = el("dl", "shortcut-list");
    for (const [key, what] of keys) {
      const dt = el("dt");
      for (const [i, part] of key.split(" or ").entries()) {
        if (i) dt.append(el("span", "muted", " or "));
        dt.append(el("kbd", "", part));
      }
      list.append(dt, el("dd", "", what));
    }
    page.append(group(title, el("p", "settings-group-about", about), list));
  }
}

// ------------------------------------------------------------------ settings
let settingsTab = "layout";
const setSettingsTab = (id) => { settingsTab = id; };
const TABLE_TITLES = [["sessions", "Sessions"], ["files", "Recently edited files"], ["commits", "Recent commits"]];

// Settings: a list of pages on the left (with a filter, as in Warp's and macOS's settings), the page on
// the right. Every page is rows of "name and help | control", in groups.
const SETTINGS_PAGES = [
  ["Dashboard", [
    ["layout", "Layout", "Which panels the dashboard shows and where they sit.", "panels grid move resize hide"],
    ["columns", "Columns", "Which columns each table shows.", "table sessions files commits hide"],
    ["appearance", "Appearance", "Theme, accent colour, text size and the font for data.", "theme dark light dimmed colour color accent font size"],
    ["tags", "Tags", "Create tags, then choose which sessions and terminals have them.", "tag tags label labels role roles session terminal release developer rename delete create assign"],
  ]],
  ["Attention", [
    ["notifications", "Notifications", "macOS notifications when a session needs you. Nothing leaves your Mac.", "sound banner notify"],
    ["alerts", "Alerts", "When the sessions table warns about a session.", "context stuck warning threshold"],
  ]],
  ["Agent", [
    ["agent", "General Agent Chat", "Turns one request into a reviewed prompt for each project.", "ai claude codex subscription plan api key model instructions prompt provider"],
  ]],
  ["Input", [
    ["voice", "Voice", "Dictate a prompt with a field's microphone or ⌃⇧V, in English or Turkish. It is recognised on this Mac.", "voice microphone dictation dictate speech speak talk language english turkish push hold toggle"],
  ]],
  ["Help", [
    ["shortcuts", "Keyboard shortcuts", "Every key terminALL listens to, by where it works.", "keys keyboard shortcuts hotkeys"],
  ]],
];
let settingsFilter = "";

function settingsInfo(id) {
  for (const [, pages] of SETTINGS_PAGES) for (const p of pages) if (p[0] === id) return p;
  return SETTINGS_PAGES[0][1][0];
}

function settingsMatches(page, words) {
  const [id, title, about, keys] = page;
  const rows = id === "shortcuts" ? SHORTCUTS.flatMap(([, , list]) => list.map(([k, what]) => k + " " + what)).join(" ")
    : (config.options[id] || []).map((r) => r.label + " " + (r.help || "")).join(" ");
  const text = `${title} ${about} ${keys} ${rows}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

function openSettings() {
  if (editor.on) return;
  openSheet("settings");
  resetAgentTools();
  settingsFilter = "";
  drawSettings();
}

function drawSettings() {
  setSheetTitle("Settings", "Esc: close");
  let box = sheetBody().querySelector(".settings");
  if (!box) {                                   // built once, so typing in the filter isn't disturbed
    box = el("div", "settings");
    const nav = el("nav", "settings-nav");
    const search = el("input", "settings-search");
    search.type = "search";
    search.placeholder = "Find a setting";
    search.spellcheck = false;
    search.addEventListener("input", () => { settingsFilter = search.value; drawSettingsNav(); });
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const first = box.querySelector(".settings-link:not([hidden])");
      if (first) first.click();
    });
    nav.append(search, el("div", "settings-links"), el("div", "settings-foot"));
    box.append(nav, el("section", "settings-main"));
    sheetBody().replaceChildren(box);
  }
  if (!config.options.notifications && (settingsTab === "notifications" || settingsTab === "alerts")) settingsTab = "layout";
  drawSettingsNav();
  box.querySelector(".settings-foot").textContent = config.savedTo
    ? "Saved to " + config.savedTo.replace(/^\/Users\/[^/]+/, "~") : "Demo: changes last until the window closes";
  const main = box.querySelector(".settings-main");
  const keep = main.dataset.tab === settingsTab ? main.scrollTop : 0;
  const [id, title, about] = settingsInfo(settingsTab);
  const page = el("div", "settings-page");
  page.append(el("h2", "settings-title", title), el("p", "settings-about", about));
  let ready = null;
  if (id === "agent") ready = agentSettings(page);       // fills in after asking Python: scroll back after it
  else if (id === "columns") columnSettings(page);
  else if (id === "tags") ready = tagSettings(page);
  else if (id === "appearance") appearanceSettings(page);
  else if (id === "shortcuts") shortcutSettings(page);
  else if (id === "voice") voiceSettings(page);
  else if (config.options[id]) overrideSettings(page, id);
  else layoutSettings(page);
  main.replaceChildren(page);
  main.dataset.tab = id;
  main.scrollTop = keep;
  if (ready) ready.then(() => { if (main.dataset.tab === id) main.scrollTop = keep; });
}

function drawSettingsNav() {
  const links = sheetBody().querySelector(".settings-links");
  if (!links) return;
  const words = settingsFilter.toLowerCase().split(/\s+/).filter(Boolean);
  links.replaceChildren();
  let any = false;
  for (const [groupName, pages] of SETTINGS_PAGES) {
    const shown = pages.filter((p) => (config.options[p[0]] || !["notifications", "alerts"].includes(p[0])) && settingsMatches(p, words));
    if (!shown.length) continue;
    any = true;
    links.append(el("div", "settings-group-name", groupName));
    for (const [id, title] of shown) {
      const link = button(title, () => { settingsTab = id; drawSettings(); }, "settings-link" + (id === settingsTab ? " active" : ""));
      if (id === settingsTab) link.setAttribute("aria-current", "page");
      links.append(link);
    }
  }
  if (!any) links.append(el("div", "settings-none", "Nothing matches"));
}

/** A settings row: the name (and a line of help) on the left, the controls on the right. */
function field(name, help, ...controls) {
  const row = el("div", "pref");
  const label = el("div", "pref-label");
  label.append(el("span", "pref-name", name));
  if (help) label.append(el("span", "pref-help", help));
  const control = el("div", "pref-control");
  control.append(...controls);
  row.append(label, control);
  return row;
}

function group(title, ...rows) {
  const box = el("div", "settings-group");
  if (title) box.append(el("h3", "group-title", title));
  const body = el("div", "group-body" + (rows.length === 1 && rows[0].classList.contains("bare") ? " plain" : ""));
  body.append(...rows);
  box.append(body);
  return box;
}

/** An on/off switch (a checkbox underneath, so it works with the keyboard and screen readers). */
function toggle(on, onChange, disabled = false) {
  const box = el("input", "switch");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  box.checked = Boolean(on);
  box.disabled = disabled;
  box.addEventListener("change", () => onChange(box.checked));
  return box;
}

function button(label, onClick, className = "") {
  const b = el("button", "btn " + className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

/** Saves settings through Python, which drops anything invalid; the page then uses what was kept. */
async function saveSettings(next) {
  const result = await api.save_settings(next);
  if (result.error) { notify(result.error, "error", 8); return false; }
  config.settings = result.settings;
  for (const p of result.problems || []) notify(p, "warning", 6);
  return true;
}

function applyLayout() {
  buildLayout(config.settings.layout);
  if (state) draw(state);
}

function layoutPreview(layout) {
  const box = el("div", "layout-preview");
  box.style.gridTemplateColumns = `repeat(${config.grid.columns}, 1fr)`;
  box.style.gridTemplateRows = `repeat(${config.grid.rows}, 1fr)`;
  for (const p of layout) {
    const cell = el("div", "preview-panel", PANELS[p.id].title);
    cell.style.gridArea = gridArea(p);
    box.append(cell);
  }
  return box;
}

function layoutSettings(page) {
  const { columns, rows } = config.grid;
  const hidden = Object.keys(PANELS).filter((id) => !config.settings.layout.some((p) => p.id === id));
  const actions = el("div", "settings-actions");
  actions.append(
    button("Edit layout", editLayout, "primary"),
    button("Reset to default", async () => {
      if (await saveSettings({ ...config.settings, layout: config.defaults.layout })) {
        applyLayout();
        drawSettings();
        notify("Layout reset to the default", "information", 3);
      }
    }),
  );
  const preview = el("div", "group-wide");
  preview.append(layoutPreview(config.settings.layout), actions);
  page.append(group("", preview,
    field("Grid", `${columns} columns by ${rows} rows. Edit the layout to move, resize, hide or add panels right on the dashboard.`),
    field("Hidden panels", "", el("span", hidden.length ? "" : "muted", hidden.length ? hidden.map((id) => PANELS[id].title).join(", ") : "None"))));
}

function columnSettings(page) {
  for (const [table, title] of TABLE_TITLES) {
    const off = new Set(config.settings.hidden_columns[table]);
    const chips = el("div", "chips");
    for (const [col, label] of config.columns[table]) {
      const chip = el("label", "chip");
      const box = el("input");
      box.type = "checkbox";
      box.checked = !off.has(col);
      box.addEventListener("change", () => toggleColumn(table, col, box.checked));
      chip.append(box, el("span", "", label || "Status dot"));
      chips.append(chip);
    }
    const wide = el("div", "group-wide");
    wide.append(chips);
    page.append(group(title, wide));
  }
  page.append(el("p", "settings-note", "When a panel is too narrow, the least useful of the shown columns are hidden too."));
}

async function toggleColumn(table, col, shown) {
  const hidden = new Set(config.settings.hidden_columns[table]);
  if (shown) hidden.delete(col);
  else hidden.add(col);
  const next = { ...config.settings, hidden_columns: { ...config.settings.hidden_columns, [table]: [...hidden] } };
  if (await saveSettings(next)) {
    for (const [id, node] of Object.entries(panelNodes)) if (node.table) fitColumns(node, PANELS[id].table);
  }
  drawSettings();          // shows what was kept: a table can't hide every column
}

const ACCENTS = ["#c4a2ff", "#79c0ff", "#56d4dd", "#7ee787", "#e3b341", "#ffa657", "#ff7b72", "#f778ba"];
const FONT_STACKS = {
  "SF Mono": 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace',
  Menlo: "Menlo, ui-monospace, monospace",
  Monaco: "Monaco, ui-monospace, monospace",
  "Courier New": '"Courier New", Courier, ui-monospace, monospace',
};

/** Theme, accent colour, text size and data font. Values were checked in Python; they are checked
 *  again here before they reach CSS. */
function applyAppearance(a) {
  const root = document.documentElement;
  root.dataset.theme = config.themes.includes(a.theme) ? a.theme : "dark";
  for (const name of ["--accent", "--title"]) root.style.removeProperty(name);
  // the accent marks selection, focus and the main action (the selected row is a tint of it); panel titles keep
  // the theme's neutral colour, whatever the accent
  if (/^#[0-9a-f]{6}$/i.test(a.accent)) root.style.setProperty("--accent", tint(a.accent));
  const [lo, hi] = config.fontSizes;
  root.style.setProperty("--font-size", clamp(Number(a.font_size) || 12.5, lo, hi) + "px");
  root.style.setProperty("--font-data", FONT_STACKS[a.data_font] || FONT_STACKS["SF Mono"]);
}

async function setAppearance(change) {
  const appearance = { ...config.settings.appearance, ...change };
  if (await saveSettings({ ...config.settings, appearance })) {
    applyAppearance(config.settings.appearance);
    applyLayout();             // redraw: colours and sizes are set on the cells
  }
  drawSettings();
}

function setting(name, ...controls) {
  const row = el("div", "setting");
  row.append(el("span", "setting-name", name), ...controls);
  return row;
}

function appearanceSettings(page) {
  const a = config.settings.appearance;
  const themes = el("span", "segmented");
  for (const t of config.themes) {
    const b = button(t[0].toUpperCase() + t.slice(1), () => setAppearance({ theme: t }), a.theme === t ? "active" : "");
    b.setAttribute("aria-pressed", String(a.theme === t));
    themes.append(b);
  }
  const swatches = el("span", "swatches");
  const plain = button("A", () => setAppearance({ accent: "" }), "swatch theme-default" + (a.accent ? "" : " active"));
  plain.title = "The theme's own colour";
  swatches.append(plain);
  for (const c of ACCENTS) {
    const sw = button("", () => setAppearance({ accent: c }), "swatch" + (a.accent === c ? " active" : ""));
    sw.style.background = tint(c);
    sw.title = c;
    sw.setAttribute("aria-label", "Accent " + c);
    swatches.append(sw);
  }
  const hex = el("input", "hex");
  hex.type = "text";
  hex.spellcheck = false;
  hex.placeholder = "#rrggbb";
  hex.value = a.accent;
  hex.setAttribute("aria-label", "Accent colour");
  hex.addEventListener("change", () => {
    const v = hex.value.trim();
    if (v === "" || /^#[0-9a-f]{6}$/i.test(v)) setAppearance({ accent: v.toLowerCase() });
    else notify("Use a colour like #d2a8ff", "warning", 3);
  });
  swatches.append(hex);

  const size = el("input");
  size.type = "range";
  [size.min, size.max] = config.fontSizes.map(String);
  size.step = "0.5";
  size.value = String(a.font_size);
  size.setAttribute("aria-label", "Text size");
  const sizeLabel = el("span", "pref-value", a.font_size + " px");
  size.addEventListener("input", () => {
    sizeLabel.textContent = size.value + " px";
    document.documentElement.style.setProperty("--font-size", size.value + "px");     // preview while dragging
  });
  size.addEventListener("change", () => setAppearance({ font_size: Number(size.value) }));

  const font = el("select");
  font.setAttribute("aria-label", "Data font");
  for (const name of config.dataFonts) {
    const option = el("option", "", name);
    option.value = name;
    option.selected = name === a.data_font;
    font.append(option);
  }
  font.addEventListener("change", () => setAppearance({ data_font: font.value }));
  const sample = el("span", "font-sample", "claude-opus  42.1k  $3.18");

  page.append(
    group("",
      field("Theme", "", themes),
      field("Accent", "Used for titles, focus and the selected row.", swatches),
      field("Text size", "", size, sizeLabel),
      field("Data font", "For tables, paths and code.", font, sample)),
    el("div", "settings-actions"),
  );
  page.lastChild.append(button("Reset appearance", () => setAppearance(config.defaults.appearance)));
}

// ------------------------------------------------------------------ notifications and alerts
// The values start as config.toml's; a change made here is saved for the window only (the terminal
// dashboard keeps reading config.toml), and setting it back to config.toml's value forgets it.
function overrideValue(section, row) {
  const own = config.settings.overrides[section] || {};
  return Object.hasOwn(own, row.key) ? own[row.key] : row.base;
}

async function setOverride(section, key, value) {
  const overrides = { ...config.settings.overrides, [section]: { ...config.settings.overrides[section], [key]: value } };
  await saveSettings({ ...config.settings, overrides });
  if (state) draw(state);          // context colours and stuck warnings use the new values right away
  drawSettings();
}

function shown(row, value) {
  if (row.kind === "bool") return value ? "on" : "off";
  if (row.kind === "sound") return value || "silent";
  return row.key === "context_window" && !value ? "0 (guess)" : `${value}${row.unit ? " " + row.unit : ""}`;
}

function overrideControl(section, row, value, disabled) {
  if (row.kind === "bool") return [toggle(value, (on) => setOverride(section, row.key, on), disabled)];
  if (row.kind === "sound") {
    const pick = el("select");
    const names = ["", ...config.sounds];
    if (!names.includes(value)) names.push(value);              // a sound set in config.toml stays selectable
    for (const name of names) {
      const option = el("option", "", name || "None (silent)");
      option.value = name;
      option.selected = name === value;
      pick.append(option);
    }
    pick.disabled = disabled;
    pick.addEventListener("change", () => {
      if (pick.value) api.play_sound(pick.value);
      setOverride(section, row.key, pick.value);
    });
    const play = button("▶", () => value && api.play_sound(value), "icon-button");
    play.title = "Play";
    play.disabled = disabled || !config.sounds.includes(value);
    return [pick, play];
  }
  const input = el("input", "number");
  input.type = "number";
  input.min = String(row.min);
  input.max = String(row.max);
  input.step = "1";
  input.value = String(value);
  input.disabled = disabled;
  input.addEventListener("change", () => {
    const v = Number(input.value);
    if (input.value.trim() !== "" && Number.isFinite(v) && v >= row.min && v <= row.max) setOverride(section, row.key, v);
    else {
      notify(`${row.label}: use a number from ${row.min} to ${row.max}`, "warning", 4);
      input.value = String(value);
    }
  });
  return row.unit ? [input, el("span", "muted", row.unit)] : [input];
}

function overrideSettings(page, section) {
  const enabled = config.options.notifications.find((r) => r.key === "enabled");
  const notifyOff = !(enabled.locked ? enabled.lockedValue : overrideValue("notifications", enabled));
  const rows = [];
  for (const row of config.options[section]) {
    const value = row.locked ? row.lockedValue : overrideValue(section, row);
    const disabled = row.locked || (section === "notifications" && row.key !== "enabled" && notifyOff);
    const line = field(row.label, row.help, ...overrideControl(section, row, value, disabled));
    const control = line.querySelector(".pref-control");
    const changed = Object.hasOwn(config.settings.overrides[section] || {}, row.key);
    if (row.locked) control.append(el("span", "pref-value", "off for this run (--no-notify)"));
    else if (changed) {
      const back = button("↺ " + shown(row, row.base), () => setOverride(section, row.key, row.base), "link-button");
      back.title = "Back to config.toml's value";
      control.append(back);
    }
    if (disabled) line.classList.add("disabled");
    rows.push(line);
  }
  page.append(group("", ...rows));
  const actions = el("div", "settings-actions");
  if (section === "notifications") {
    actions.append(button("Send a test notification", async () => {
      const r = await api.test_notification();
      notify(r.sent ? "Sent — it should appear in the corner of the screen" : "Not sent: " + (r.reason || "unknown reason"),
        r.sent ? "information" : "warning", 5);
    }));
  }
  if (Object.keys(config.settings.overrides[section] || {}).length) {
    actions.append(button("Use config.toml's values", async () => {
      await saveSettings({ ...config.settings, overrides: { ...config.settings.overrides, [section]: {} } });
      if (state) draw(state);
      drawSettings();
    }));
  }
  page.append(actions);
  page.append(el("p", "settings-note", "Changes here apply to this window. The terminal dashboard reads config.toml."));
}

// ------------------------------------------------------------------ layout editor
// Edits a copy of the layout right on the dashboard; nothing is saved until Save (or Enter).
const editor = { on: false, layout: [], selected: null, drag: null };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function editLayout() {
  closeSheet();
  editor.on = true;
  editor.layout = config.settings.layout.map((p) => ({ ...p }));
  editor.selected = editor.layout.length ? editor.layout[0].id : null;
  document.body.classList.add("editing");
  document.getElementById("edit-bar").hidden = false;
  drawEditor();
}

function drawEditor() {
  buildLayout(editor.layout);
  if (state) draw(state);
  const root = document.getElementById("layout");
  const cells = document.createDocumentFragment();
  for (let y = 0; y < config.grid.rows; y++) {
    for (let x = 0; x < config.grid.columns; x++) {
      const cell = el("div", "grid-cell");
      cell.style.gridArea = gridArea({ x, y, w: 1, h: 1 });
      cells.append(cell);
    }
  }
  root.prepend(cells);
  for (const p of editor.layout) {
    const node = panelNodes[p.id];
    const frame = el("div", "edit-frame");
    const hide = el("button", "edit-hide", "✕");
    hide.type = "button";
    hide.title = "Hide this panel";
    hide.addEventListener("pointerdown", (e) => e.stopPropagation());
    hide.addEventListener("click", () => hidePanel(p.id));
    const handle = el("div", "edit-resize");
    handle.title = "Drag to resize";
    frame.append(el("div", "edit-label"), hide, handle);
    frame.addEventListener("pointerdown", (e) => startDrag(e, p.id, e.target === handle ? "resize" : "move"));
    node.panel.append(frame);
    node.label = frame.firstChild;
  }
  drawEditBar();
  markEdited();
}

function markEdited() {
  for (const p of editor.layout) {
    const node = panelNodes[p.id];
    node.panel.classList.toggle("edit-selected", p.id === editor.selected);
    node.label.textContent = `${PANELS[p.id].title}  ·  ${p.w} × ${p.h}`;
  }
}

function drawEditBar() {
  const bar = document.getElementById("edit-bar");
  const hidden = Object.keys(PANELS).filter((id) => !editor.layout.some((p) => p.id === id));
  const add = el("span", "edit-add");
  if (hidden.length) {
    add.append(el("span", "muted", "Add: "));
    for (const id of hidden) add.append(button("+ " + PANELS[id].title, () => addPanel(id), "small"));
  }
  bar.replaceChildren(
    el("span", "edit-help", "Editing the layout · drop a panel on another to swap them (middle) or split its space (an edge) · drag a corner to resize · arrows move, Shift+arrows resize"),
    add,
    el("span", "spacer"),
    button("Reset to default", () => relayout(config.defaults.layout.map((p) => ({ ...p })))),
    button("Cancel", cancelEdit),
    button("Save", saveEdit, "primary"),
  );
}

function cellSize() {
  const root = document.getElementById("layout");
  const box = root.getBoundingClientRect();
  const css = getComputedStyle(root);
  const gap = parseFloat(css.columnGap) || 0;
  return {
    w: (box.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) + gap) / config.grid.columns,
    h: (box.height - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) + gap) / config.grid.rows,
  };
}

function startDrag(e, id, kind) {
  if (e.button !== 0) return;
  e.preventDefault();
  editor.selected = id;
  markEdited();
  const start = { ...editor.layout.find((p) => p.id === id) };
  editor.drag = { id, kind, x0: e.clientX, y0: e.clientY, start, cell: cellSize(), proposal: null };
  document.body.classList.add(kind === "move" ? "dragging" : "resizing");
  if (kind === "move") panelNodes[id].panel.classList.add("drag-source");
}

// Listening on the document keeps a drag going when the pointer leaves the panel
document.addEventListener("pointermove", (e) => {
  const d = editor.drag;
  if (!d) return;
  if (e.buttons === 0) { endDrag(false); return; }  // the button was released outside the window
  if (d.kind === "move") {
    moveTag(e, d);
    d.proposal = propose(e, d);
    showPreview(d.proposal);
    return;
  }
  const dw = Math.round((e.clientX - d.x0) / d.cell.w);
  const dh = Math.round((e.clientY - d.y0) / d.cell.h);
  place(d.id, { ...d.start, w: d.start.w + dw, h: d.start.h + dh }, "resize");
});

const SIDES = { top: "Above", bottom: "Below", left: "Left of", right: "Right of" };
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Which part of a panel the pointer is over: its middle (swap) or the nearest edge (split). The
 *  current choice is kept a little past the line, so the preview doesn't flicker on it. */
function zoneAt(rx, ry, current) {
  const inner = current === "center" ? [0.25, 0.75] : current ? [0.35, 0.65] : [0.3, 0.7];
  if (rx > inner[0] && rx < inner[1] && ry > inner[0] && ry < inner[1]) return "center";
  return [["top", ry], ["bottom", 1 - ry], ["left", rx], ["right", 1 - rx]].sort((a, b) => a[1] - b[1])[0][0];
}

/** What dropping here would do. Over another panel: its middle swaps the two, an edge splits its
 *  space. Over empty cells or its own spot: a plain move. */
function propose(e, d) {
  const grid = config.grid;
  for (const p of editor.layout) {
    if (p.id === d.id) continue;
    const r = panelNodes[p.id].panel.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
    const previous = d.proposal && d.proposal.target === p.id ? d.proposal.zone : null;
    const zone = zoneAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, previous);
    const title = PANELS[p.id].title;
    if (zone === "center") return { layout: swap(editor.layout, d.id, p.id), text: "Swap with " + title, target: p.id, zone };
    const next = split(editor.layout, d.id, p.id, zone, grid);
    if (next) return { layout: next, text: `${SIDES[zone]} ${title}`, target: p.id, zone };
    return { layout: swap(editor.layout, d.id, p.id), text: `Swap with ${title} (too small to split)`, target: p.id, zone };
  }
  const s = d.start;
  const x = clamp(s.x + Math.round((e.clientX - d.x0) / d.cell.w), 0, grid.columns - s.w);
  const y = clamp(s.y + Math.round((e.clientY - d.y0) / d.cell.h), 0, grid.rows - s.h);
  if (x === s.x && y === s.y) return null;
  const next = move(editor.layout, d.id, x, y, grid);
  if (next) return { layout: next, text: "Move here" };
  return { layout: null, blocked: { x, y, w: s.w, h: s.h }, text: "No room here: drop it on a panel to swap or split" };
}

/** Pixel box of a grid rectangle inside the layout (the ghost layer is positioned over it). */
function boxOf(p) {
  const css = getComputedStyle(document.getElementById("layout"));
  const gap = parseFloat(css.columnGap) || 0;
  const cell = cellSize();
  return { left: parseFloat(css.paddingLeft) + p.x * cell.w, top: parseFloat(css.paddingTop) + p.y * cell.h,
           width: p.w * cell.w - gap, height: p.h * cell.h - gap };
}

function setBox(node, box) {
  for (const k of ["left", "top", "width", "height"]) node.style[k] = box[k] + "px";
}

// Ghosts outline where panels would end up. They are kept while the pointer moves, so a change of
// plan slides them (CSS transitions) instead of redrawing them in a new spot.
const ghosts = new Map();

function ghostLayer() {
  const root = document.getElementById("layout");
  let layer = root.querySelector(".ghost-layer");
  if (!layer) {
    layer = el("div", "ghost-layer");
    root.append(layer);
    ghosts.clear();
  }
  return layer;
}

/** Outlines where each panel would end up; the dragged one carries what the drop will do. */
function showPreview(proposal) {
  const d = editor.drag;
  const signature = proposal ? JSON.stringify([proposal.layout, proposal.blocked, proposal.text]) : "";
  if (d && d.shown === signature) return;
  if (d) d.shown = signature;
  const layer = ghostLayer();
  const wanted = new Map();              // ghost key -> {box, from, title, action, kind}
  if (proposal && !proposal.layout) {
    wanted.set("blocked", { box: boxOf(proposal.blocked), title: proposal.text, kind: "blocked" });
  } else if (proposal) {
    for (const p of proposal.layout) {
      const before = editor.layout.find((q) => q.id === p.id);
      const dragged = d && p.id === d.id;
      if (!dragged && before && gridArea(before) === gridArea(p)) continue;
      wanted.set(p.id, { box: boxOf(p), from: before && boxOf(before), title: PANELS[p.id].title,
                         action: dragged ? proposal.text : "", kind: dragged ? "dragged" : "" });
    }
  }
  for (const [key, ghost] of ghosts) {
    if (wanted.has(key)) continue;
    ghosts.delete(key);
    ghost.classList.add("leaving");      // fades out, then goes
    setTimeout(() => ghost.remove(), calm() ? 0 : 180);
  }
  for (const [key, want] of wanted) {
    let ghost = ghosts.get(key);
    if (!ghost) {
      ghost = el("div", "ghost entering");
      ghost.append(el("div", "ghost-title"), el("div", "ghost-action"));
      setBox(ghost, want.from || want.box);  // starts where the panel is now, then slides to where it would go
      layer.append(ghost);
      ghosts.set(key, ghost);
      ghost.getBoundingClientRect();         // commit the start box so the change below is animated
    }
    ghost.className = "ghost" + (want.kind ? " " + want.kind : "");
    ghost.firstChild.textContent = want.title;
    ghost.lastChild.textContent = want.action || "";
    setBox(ghost, want.box);
  }
}

/** A small tag with the panel's name that follows the pointer while it is dragged. */
function moveTag(e, d) {
  if (!d.tag) {
    d.tag = el("div", "drag-tag", PANELS[d.id].title);
    document.body.append(d.tag);
  }
  d.tag.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
}

/** Changes the layout and lets each panel glide from where it was to its new place. */
function relayout(next) {
  const before = new Map(Object.entries(panelNodes).map(([id, node]) => [id, node.panel.getBoundingClientRect()]));
  editor.layout = next;
  drawEditor();
  if (calm()) return;
  for (const [id, node] of Object.entries(panelNodes)) {
    const a = before.get(id);
    const b = node.panel.getBoundingClientRect();
    let glide = null;
    if (!a) {
      glide = node.panel.animate([{ opacity: 0, transform: "scale(0.97)" }, { opacity: 1, transform: "none" }],
                                 { duration: 220, easing: "ease-out" });
    } else if (a.left !== b.left || a.top !== b.top || a.width !== b.width || a.height !== b.height) {
      glide = node.panel.animate([
        { transformOrigin: "top left", transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` },
        { transformOrigin: "top left", transform: "none" },
      ], { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
    // macOS pauses drawing in a hidden window: don't leave a panel waiting at its old spot until then
    if (glide) setTimeout(() => glide.finish(), 400);
  }
}

/** Ends a drag; a move is applied when it was released over a spot that works. */
function endDrag(apply = true) {
  const d = editor.drag;
  if (!d) return;
  editor.drag = null;
  document.body.classList.remove("dragging", "resizing");
  for (const node of Object.values(panelNodes)) node.panel.classList.remove("blocked", "drag-source");
  if (d.tag) d.tag.remove();
  showPreview(null);
  if (apply && d.kind === "move" && d.proposal && d.proposal.layout) relayout(d.proposal.layout);
}
document.addEventListener("pointerup", () => endDrag(true));
document.addEventListener("pointercancel", () => endDrag(false));

/** Moves or resizes a panel inside the grid; a spot taken by another panel is refused. */
function place(id, next, kind) {
  const { columns, rows, minWidth, minHeight } = config.grid;
  if (kind === "move") {
    next.x = clamp(next.x, 0, columns - next.w);
    next.y = clamp(next.y, 0, rows - next.h);
  } else {
    next.w = clamp(next.w, minWidth, columns - next.x);
    next.h = clamp(next.h, minHeight, rows - next.y);
  }
  const blocked = editor.layout.some((p) => p.id !== id && overlaps(p, next));
  panelNodes[id].panel.classList.toggle("blocked", blocked);
  if (blocked) return false;
  Object.assign(editor.layout.find((p) => p.id === id), next);
  panelNodes[id].panel.style.gridArea = gridArea(next);
  markEdited();
  return true;
}

function hidePanel(id) {
  const next = editor.layout.filter((p) => p.id !== id);
  if (editor.selected === id) editor.selected = next.length ? next[0].id : null;
  relayout(next);
}

/** Puts a hidden panel back: in free space, or in half of the largest panel when there is none. */
function addPanel(id) {
  const next = add(editor.layout, id, config.grid);
  if (!next) { notify("There's no room for it: make a panel bigger first so it can be split", "warning", 5); return; }
  editor.selected = id;
  relayout(next);
}

async function saveEdit() {
  if (await saveSettings({ ...config.settings, layout: editor.layout })) {
    endEdit();
    notify("Layout saved", "information", 2);
  }
}

function cancelEdit() { endEdit(); }

function endEdit() {
  editor.on = false;
  editor.drag = null;
  document.body.classList.remove("editing", "dragging", "resizing");
  document.getElementById("edit-bar").hidden = true;
  applyLayout();
}

/** Keys while the layout is being edited. Returns true when the key was used. */
function editKey(e) {
  const k = e.key;
  if (k === "Escape") { cancelEdit(); return true; }
  if (k === "Enter") { saveEdit(); return true; }
  if (k === "Tab" && editor.layout.length) {
    const i = editor.layout.findIndex((p) => p.id === editor.selected);
    editor.selected = editor.layout[(i + (e.shiftKey ? -1 : 1) + editor.layout.length) % editor.layout.length].id;
    markEdited();
    return true;
  }
  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
  const p = editor.layout.find((q) => q.id === editor.selected);
  if (arrow && p) {
    const [dx, dy] = arrow;
    if (e.shiftKey) place(p.id, { ...p, w: p.w + dx, h: p.h + dy }, "resize");
    else place(p.id, { ...p, x: p.x + dx, y: p.y + dy }, "move");
    return true;
  }
  if ((k === "Backspace" || k === "Delete") && p) { hidePanel(p.id); return true; }
  return false;
}

// ------------------------------------------------------------------ selection and keys
function select(key) {
  view.selected = key;
  if (state) {
    for (const tr of document.querySelectorAll("#sessions-table tbody tr")) tr.classList.toggle("selected", tr.dataset.key === key);
    const row = document.querySelector(`#sessions-table tr.selected`);
    if (row) row.scrollIntoView({ block: "nearest" });
  }
  refresh();
}

function moveSelection(step) {
  if (!state) return;
  const keys = state.sessions.rows.map((r) => r.key);
  if (!keys.length) return;
  const i = keys.indexOf(view.selected);
  select(keys[Math.min(keys.length - 1, Math.max(0, (i < 0 ? 0 : i + step)))]);
}

document.addEventListener("keydown", async (e) => {
  if (e.metaKey && e.key.toLowerCase() === "k" && !editor.on) { e.preventDefault(); togglePalette(); return; }
  if (palette.open) {                                       // the palette's field handles its own keys
    if (e.target.id !== "palette-input") { paletteKey(e); document.getElementById("palette-input").focus(); }
    return;
  }
  if (e.metaKey && e.key === ",") { e.preventDefault(); openSettings(); return; }     // the macOS Settings key
  if (sheet.mode === "replies" && e.metaKey && e.key === "Enter") {
    if (e.target.closest && e.target.closest(".reply-composer")) {     // only from the reply itself
      e.preventDefault();
      if (isSubmitKey(e)) sendReply();
    }
    return;
  }
  if (sheet.mode === "agent" && e.metaKey && e.key === "Enter") {
    e.preventDefault();
    if (isSubmitKey(e)) draftAgent();                       // not while an input method composes
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;          // ⌘C, ⌘V, ⌘Q… stay with macOS
  if (editor.on) {
    if (editKey(e)) e.preventDefault();
    return;
  }
  if (sheet.mode) {                                         // a view is open: the dashboard's keys wait
    if (sheetKey(e.key, e)) e.preventDefault();
    return;
  }
  const target = e.target;
  if (target === message()) {
    if (e.key === "Enter") { e.preventDefault(); sendMessage(); }
    else if (e.key === "Escape") { e.preventDefault(); back(); }
    return;
  }
  if (target === command()) {
    if (e.key === "Enter") { e.preventDefault(); runCommand(); }
    else if (e.key === "Tab") { e.preventDefault(); completeCommand(); }
    else if (e.key === "ArrowDown" && menu.open) { e.preventDefault(); menu.move(1); }
    else if (e.key === "ArrowUp" && menu.open) { e.preventDefault(); menu.move(-1); }
    else if (e.key === "Escape") { e.preventDefault(); back(); }
    return;
  }
  const actions = {
    ArrowDown: () => moveSelection(1), ArrowUp: () => moveSelection(-1),
    Enter: () => focusMessage(), i: () => focusMessage(),
    "/": () => { focusCommand(); if (!command().value) fill("/"); },
    t: () => toggleFiles(),
    f: () => toggleFeed(),
    a: () => toggleClosed(),
    n: () => toggleAttention(),
    l: () => showTimeline(false),
    g: () => showAgent(),
    s: () => showLibrary(),
    p: () => showPresets(),
    c: () => showCompare(),
    y: () => showReplies(),
    q: () => showQuestion(),
    ",": () => openSettings(),
    d: () => showChanges(),
    Escape: () => back(),
  };
  const action = actions[e.key];
  if (action) { e.preventDefault(); action(); }
});

async function back() {
  if (menu.close()) return;
  await api.cancel();
  document.activeElement && document.activeElement.blur();
  refresh();
}

// Links inside the page must never navigate the window away from the dashboard
document.addEventListener("click", (e) => { if (e.target.closest("a")) e.preventDefault(); });
document.getElementById("open-settings").addEventListener("click", () => openSettings());
document.getElementById("open-palette").addEventListener("click", () => togglePalette());
document.getElementById("attention").addEventListener("click", () => toggleAttention());
document.getElementById("bar-agent").addEventListener("click", () => showAgent());

const CHAIN_STATE = {                                    // short: the header has little room
  "waiting for the earlier step": ["waiting", "muted"], "needs input": ["needs a session", "warn"],
  "awaiting approval": ["approve", "warn"], sending: ["sending", "accent"], staged: ["sending", "accent"],
  submitted: ["sending", "accent"], blocked: ["blocked", "err"], failed: ["failed", "err"],
  "delivery uncertain": ["check delivery", "warn"], "running in the background": ["running", "accent"],
  "waiting for your answer": ["asks you", "warn"],
};

/** The header's chain tracker: the chains under way, or the cards waiting for an approval. */
function drawAgentBar(a) {
  const bar = document.getElementById("bar-agent");
  const chains = a ? a.chains : [];
  const runs = a ? a.runs || 0 : 0, asking = a ? a.asking || 0 : 0;
  if (!a || (!chains.length && !a.ready && !runs)) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.replaceChildren();
  if (!chains.length && runs) {             // background runs on cards of their own
    bar.append(el("span", "t-accent", "⇉ "), el("span", "t-bright", `${runs} in the background`),
      el("span", asking ? "t-warn" : "t-muted", asking ? ` · ${asking} ask${asking === 1 ? "s" : ""} you` : " · running"));
  } else if (chains.length === 1) {
    const c = chains[0];
    const [what, tone] = CHAIN_STATE[c.state] || [c.state, "muted"];
    bar.append(el("span", "t-accent", "⇉ "), el("span", "t-bright", c.project), el("span", "t-muted", ` ${c.step}/${c.steps} `),
      el("span", "t-" + tone, (c.agent ? c.agent + " · " : "") + what));
  } else if (chains.length) {
    const needs = chains.filter((c) => ["awaiting approval", "needs input", "blocked", "failed", "delivery uncertain", "waiting for your answer"].includes(c.state)).length;
    bar.append(el("span", "t-accent", "⇉ "), el("span", "t-bright", `${chains.length} chains`),
      el("span", needs ? "t-warn" : "t-muted", needs ? ` · ${needs} need${needs === 1 ? "s" : ""} you` : " · running"));
  } else {
    bar.append(el("span", "t-accent", "⇉ "), el("span", "t-warn", `${a.ready} card${a.ready === 1 ? "" : "s"} to approve`));
  }
  bar.title = chains.map((c) => `${c.project}: step ${c.step} of ${c.steps} — ${c.state}`).join("\n") + (chains.length ? "\n" : "")
    + "General Agent Chat (g)";
}
document.getElementById("palette").addEventListener("click", (e) => { if (e.target.id === "palette") closePalette(); });
document.getElementById("palette-input").addEventListener("input", () => { palette.active = 0; drawPalette(); });
document.getElementById("palette-input").addEventListener("keydown", paletteKey);
// A click on the shade around an open view closes it
document.getElementById("overlay").addEventListener("click", (e) => { if (e.target.id === "overlay") closeSheet(); });

// ------------------------------------------------------------------ voice input
// A field's microphone button dictates into that field, as in ChatGPT, Claude or Gemini: the message field, a reply,
// General Agent Chat's request or an agent's message field. ⌃⇧V dictates into the field that had the cursor when it
// started, else the selected row's message field. The words
// go in at the cursor for the user to edit and send; nothing is ever sent from here (voice.js decides where
// they may go). Recognition runs in Python, on this Mac (voice.py).
const VOICE_DEFAULTS = { voice_locale: "en-US", voice_mode: "toggle" };
const VOICE_LOCALES = [{ id: "en-US", label: "English" }, { id: "tr-TR", label: "Turkish" }];
const VOICE_STATUS = { starting: "Starting…", listening: "Listening…", transcribing: "Finishing…",
                       denied: "Not allowed", unavailable: "Unavailable", error: "Didn't work" };
const VOICE_PROBLEM_TITLE = { denied: "Voice input isn't allowed", unavailable: "Voice input isn't available",
                              error: "Voice input stopped" };
// what the bar says when there are no words yet (with reduced motion, this is how the state shows)
const BAR_LABEL = { starting: "Starting…", transcribing: "Finishing…" };
const voiceSetting = (key) => (config && config.settings && config.settings[key]) || VOICE_DEFAULTS[key];
const voiceLocales = () => (config && config.voice && config.voice.locales && config.voice.locales.length ? config.voice.locales : VOICE_LOCALES);
const localeName = (id) => (voiceLocales().find((l) => l.id === id) || { label: id }).label;
/** The fields a recording could write into now, and the session each writes to. */
function voiceNow() {
  return {
    selected: view.selected ?? null,
    selectedName: composer.fields && composer.fields.target ? composer.fields.target.name : "",
    message: message(),
    reply: sheet.mode === "replies" && reply.area
      ? { node: reply.area, key: reply.key, name: reply.composer && reply.composer.target ? reply.composer.target.name : "" } : null,
    agent: sheet.mode === "agent" ? sheetBody().querySelector(".agent-request") : null,
  };
}

const voice = createVoice({
  api: () => api,
  locale: () => voiceSetting("voice_locale"),
  mode: () => voiceSetting("voice_mode"),
  pin: (field) => pinTarget(field || document.activeElement, voiceNow()),
  onChange: (s) => drawVoice(s),
  onText: (text, target) => voiceText(text, target),
});

let voiceSaid = "";          // what the live region last announced: a phase, never every word heard

function announce(text) {
  if (text === voiceSaid) return;
  voiceSaid = text;
  document.getElementById("voice-live").textContent = text;
}

function drawVoice(s) {
  const name = localeName(s.locale || voiceSetting("voice_locale"));
  for (const ref of mics) {                                  // also those not shown now (another agent's)
    const mic = ref.deref();
    if (mic) drawMic(mic, s); else mics.delete(ref);
  }
  announce(s.phase === "starting" ? `Starting to listen in ${name}` : s.phase === "listening" ? `Listening in ${name}`
    : s.phase === "transcribing" ? "Finishing" : PROBLEMS.includes(s.phase) ? s.message : s.message || voiceSaid);
  drawDictation(s, name);
  if (s.phase === "ready" && s.message) {                 // a short note once a recording ends ("Nothing was heard.")
    notify(s.message, "information", 4);
    voice.dismiss();
  }
}

/** A field's microphone: pressed while that field is being dictated into; its title says how to stop. */
function drawMic(mic, s) {
  const running = ["starting", "listening", "transcribing"].includes(s.phase);
  const mine = running && Boolean(s.target) && s.target.node === mic.voiceField();
  const name = localeName(s.locale || voiceSetting("voice_locale"));
  const push = s.mode === "push";
  mic.setAttribute("aria-pressed", String(mine));
  mic.dataset.state = mine ? s.phase : "ready";
  mic.setAttribute("aria-label", running ? "Stop dictating" : `Dictate in ${name}`);
  mic.title = s.phase === "transcribing" ? "Finishing the last words · Esc: cancel"
    : running ? `Listening in ${name} · ${push && s.held ? "let go of ⌃⇧V" : "click or ⌃⇧V"} to stop · Esc: cancel`
    : `Dictate in ${name} (${push ? "or hold ⌃⇧V" : "or ⌃⇧V"}) · the language is in Settings › Voice`;
}

/** Makes `mic` the microphone of `field()`: a click starts dictating into that field (the cursor goes there),
 *  and again stops. The field it writes to is the one it was made for, wherever the cursor is. */
const mics = new Set();       // every microphone made, held weakly: one of a closed view goes with it

function wireMic(mic, field) {
  mic.voiceField = field;
  mics.add(new WeakRef(mic));
  mic.addEventListener("mousedown", (e) => e.preventDefault());     // the cursor stays in the field it dictates into
  mic.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); });
  mic.addEventListener("click", () => {
    const node = field();
    if (!voice.running()) {
      if (!node || node.disabled) return;
      node.focus();
    }
    voice.click(node);
  });
  drawMic(mic, voice.snapshot());
  return mic;
}

/** A microphone button for a composer's bar, dictating into `field`. */
function micButton(field) {
  const mic = el("button", "btn field-mic");
  mic.type = "button";
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const rect = document.createElementNS(NS, "rect");
  for (const [k, v] of [["x", "9"], ["y", "3"], ["width", "6"], ["height", "11"], ["rx", "3"]]) rect.setAttribute(k, v);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21");
  svg.append(rect, path);
  mic.append(svg);
  return wireMic(mic, () => field);
}

// ------------------------------------------------------------------ dictation in the field
// While a recording runs, the field being dictated into shows it: an accent ring around the field, and a bar
// at its right end with a live level, the newest words heard, Cancel and Done. A problem is a short note just
// above the field. Not a dialog: only its buttons take clicks, and the cursor stays in the field. voice.js
// says what shows (dictationView) and where (barPlacement, problemPlacement); this draws it.
const dictation = {
  root: document.getElementById("voice-dictation"),
  target: null,              // the field the last recording was pinned to: where a problem shows too
  field: null,               // the field drawn as dictating now (its ring and the room kept for the bar)
  words: "",
};
const dictationPart = (sel) => dictation.root.querySelector(sel);

function drawDictation(s, name) {
  const v = dictationView(s);
  if (s.target) dictation.target = s.target;
  dictation.root.dataset.state = v.state;
  const bar = dictationPart(".dictation-bar");
  bar.hidden = !v.bar;
  bar.style.setProperty("--level", String(v.level));
  const words = v.partial ? wordsTail(v.partial) : v.state === "listening" ? `Listening in ${name}…` : BAR_LABEL[v.state] || "";
  if (words !== dictation.words) {                    // only when it changed: what is read aloud stays put
    dictation.words = words;
    dictationPart(".dictation-words").textContent = words;
  }
  dictationPart(".dictation-words").classList.toggle("hint", !v.partial);
  dictationPart(".dictation-done").hidden = !v.done;
  const problem = dictationPart(".dictation-problem");
  problem.hidden = !v.problem;
  dictationPart(".dictation-problem-title").textContent = v.problem ? VOICE_PROBLEM_TITLE[v.state] : "";
  dictationPart(".dictation-problem-about").textContent = v.message;
  markField(v.bar ? dictationField() : null);
  placeDictation();
}

/** The field being dictated into, while it is shown; null when it is gone or hidden. */
function dictationField() {
  const node = dictation.target && dictation.target.node;
  return node && node.isConnected && node.offsetParent !== null ? node : null;
}

// the box a field is drawn in: a composer around a text area, else the field itself
const fieldBox = (node) => node.closest(".agent-composer, .reply-composer, .agents-composer, .agents-say") || node;

/** Rings the field being dictated into (its box) and keeps room on its right for the bar; takes them back. */
function markField(node) {
  const was = dictation.field;
  if (was && was !== node) {
    fieldBox(was).classList.remove("dictating");
    was.classList.remove("dictation-room");
    was.style.removeProperty("--dictation-room");
  }
  dictation.field = node;
  if (node) {
    fieldBox(node).classList.add("dictating");
    node.classList.add("dictation-room");
  }
}

function placeDictation() {
  const node = dictationField();
  const r = node ? node.getBoundingClientRect() : null;
  const field = r && r.width && r.height ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
  const view = { width: window.innerWidth, height: window.innerHeight, top: document.getElementById("bar").getBoundingClientRect().bottom };
  const bar = dictationPart(".dictation-bar");
  if (!bar.hidden) {
    const at = barPlacement(field, view, { width: bar.offsetWidth, height: bar.offsetHeight });
    bar.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
    if (node && at.where === "inside") node.style.setProperty("--dictation-room", `${at.room}px`);
  }
  const problem = dictationPart(".dictation-problem");
  if (!problem.hidden) {
    const at = problemPlacement(field, view, { width: problem.offsetWidth, height: problem.offsetHeight });
    problem.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
  }
}

/** The finished words: into the field they were dictated for, or kept and offered back. */
function voiceText(text, target) {
  if (placement(target, voiceNow()) === "insert") {
    insertInto(target.node, text);
    if (target.kind === "message" && composer.mode !== "session") notify("The dictated words are in Write to session (i).", "information", 4);
    if (target.kind === "field" && target.node.offsetParent === null) notify(`The dictated words are in ${target.name}.`, "information", 5);
    announce(`Dictated text put in ${target.kind === "agent" ? "General Agent Chat" : target.kind === "field" ? target.name : "the field"}`);
    return;
  }
  offerVoice(text, target);
}

/** `text` at the field's cursor (or in place of its selection), as if typed, so its own listeners run. */
function insertInto(node, text) {
  const end = node.value.length;
  const r = insertText(node.value, node.selectionStart ?? end, node.selectionEnd ?? end, text);
  node.value = r.value;
  node.dispatchEvent(new Event("input", { bubbles: true }));
  const at = document.activeElement;
  if (node.offsetParent !== null && (!at || at === document.body || at === node || at.closest(".field-mic"))) node.focus();
  node.setSelectionRange(r.cursor, r.cursor);
}

const offerName = (t) => (t.kind === "agent" ? "General Agent Chat" : t.name);

/** The words, kept when their field is gone or now writes to another session; they go only back to it. */
function offerVoice(text, target) {
  const panel = document.getElementById("voice-offer");
  const listed = target.kind === "field" ? false : target.kind !== "message"
    || (target.key !== null && state && state.sessions.rows.some((r) => r.key === target.key));
  const about = target.kind === "message"
    ? (listed ? `You dictated this for ${target.name}, but another row is selected now, so nothing was put in the field.`
              : `You dictated this for ${target.key === null ? "no row" : target.name}, which isn't listed now, so nothing was put in a field. Select the words to copy them.`)
    : target.kind === "reply" ? `You dictated this as a reply to ${target.name}, and that view has closed.`
    : target.kind === "field" ? `You dictated this into ${target.name}, which has closed. Select the words to copy them.`
    : "You dictated this into General Agent Chat, which has closed.";
  const actions = el("div", "voice-panel-actions");
  const close = () => { panel.hidden = true; panel.replaceChildren(); };
  if (listed) {
    actions.append(button(target.kind === "agent" ? "Insert into General Agent Chat" : `Insert into the draft for ${offerName(target)}`,
                          () => { close(); insertOffered(text, target); }, "primary"));
  }
  actions.append(button("Discard", close));
  panel.replaceChildren(el("div", "voice-panel-title", "Dictated text kept"), el("p", "voice-panel-about", about),
                        el("blockquote", "voice-heard", text), actions);
  panel.hidden = false;
  announce("Dictated text kept: its field is gone");
}

async function insertOffered(text, target) {
  if (target.kind === "message") {
    if (!state || !state.sessions.rows.some((r) => r.key === target.key)) {
      notify(`${target.name} isn't listed any more, so the words weren't put anywhere.`, "warning", 6);
      return;
    }
    if (sheet.mode) closeSheet();
    select(target.key);                                    // the field writes to that row again before it gets the words
    setInputMode("session");
    insertInto(message(), text);
    return;
  }
  if (target.kind === "reply") {
    if (sheet.mode === "replies" && reply.key === target.key && reply.area) { insertInto(reply.area, text); return; }
    const draft = reply.drafts.get(target.key) || "";
    reply.drafts.set(target.key, insertText(draft, draft.length, draft.length, text).value);
    notify(`Added to your reply draft for ${target.name}. Select that row and press y to edit and send it.`, "information", 6);
    return;
  }
  if (sheet.mode !== "agent") await showAgent();
  const area = sheet.mode === "agent" ? sheetBody().querySelector(".agent-request") : null;
  if (area) insertInto(area, text);
  else offerVoice(text, target);                           // the chat didn't open: the words stay on offer
}

/** Settings › Voice: the language and how ⌃⇧V works. */
function voiceSettings(page) {
  const modes = (config.voice && config.voice.modes) || ["toggle", "push"];
  const MODE_LABELS = { toggle: "Press to start and stop", push: "Hold to talk" };
  const save = async (change) => {
    if (await saveSettings({ ...config.settings, ...change })) { drawSettings(); drawVoice(voice.snapshot()); }
  };
  const choice = (items, current, key, label) => {
    const box = el("span", "segmented");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", label);
    for (const [id, text] of items) {
      const b = button(text, () => save({ [key]: id }), current === id ? "active" : "");
      b.setAttribute("aria-pressed", String(current === id));
      box.append(b);
    }
    return box;
  };
  page.append(group("",
    field("Language", "The language you dictate in. If it isn't downloaded for dictation yet, download it under System Settings › Keyboard › Dictation.",
          choice(voiceLocales().map((l) => [l.id, l.label]), voiceSetting("voice_locale"), "voice_locale", "Language")),
    field("Shortcut ⌃⇧V", "Press to start and stop: press once to listen and again to stop. Hold to talk: it listens while you hold the keys and stops when you let go.",
          choice(modes.map((m) => [m, MODE_LABELS[m] || m]), voiceSetting("voice_mode"), "voice_mode", "Shortcut"))));
  page.append(el("p", "settings-note", "Your voice is turned into text on this Mac and never sent to a server. The microphone button next to a field's Send button (the message field, a reply, General Agent Chat or an agent's message field) starts and stops it, and the words go into that field; ⌃⇧V puts them where the cursor was when you started. Either way you edit and send them: nothing is sent by voice. Esc, Cancel, or switching to another app, cancels. While it listens, the field shows it: a bar at its right end follows your voice and shows the newest words heard, with Cancel and Done."));
}

function voiceSetup() {
  wireMic(document.getElementById("message-mic"), message);
  const cancel = dictationPart(".dictation-cancel"), done = dictationPart(".dictation-done");
  const retry = dictationPart(".voice-retry"), dismiss = dictationPart(".voice-dismiss");
  for (const b of [cancel, done, retry, dismiss]) {
    b.addEventListener("mousedown", (e) => e.preventDefault());    // the cursor stays in the field it dictates into
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); });
  }
  cancel.addEventListener("click", () => voice.cancel());
  done.addEventListener("click", () => voice.stop());
  retry.addEventListener("click", () => {                         // into the same field, while it is there
    const field = dictation.target && dictation.target.node;
    voice.dismiss();
    voice.start(field && field.isConnected ? field : undefined);
  });
  dismiss.addEventListener("click", () => voice.dismiss());
  window.addEventListener("resize", () => placeDictation());
  // before every other key handler (the palette, the views, the fields): ⌃⇧V and, while listening, Esc are voice input's
  for (const type of ["keydown", "keyup"]) {
    window.addEventListener(type, (e) => {
      if (voice.key(type, e)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  }
  // a key release can't arrive once the window is left: the recording is dropped (a field's own blur doesn't bubble here)
  window.addEventListener("blur", (e) => { if (e.target === window) voice.blur(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) voice.blur(); });
  drawVoice(voice.snapshot());
}
voiceSetup();

// ------------------------------------------------------------------ refresh loop
let inFlight = null;
let again = false;     // something changed while a request was out: ask again as soon as it returns
let timer = null;

function refresh() {
  if (!api) return;
  if (inFlight) { again = true; return; }
  clearTimeout(timer);
  inFlight = api.state({ ...view })
    .then((s) => {
      draw(s);
      if (sheet.mode === "replies") return reloadReplies();
      if (sheet.mode === "question") return reloadQuestion();
      if (sheet.mode === "timeline" && Date.now() - tl.loaded > TIMELINE_RELOAD_MS) return loadTimeline();
      if (sheet.mode === "agent") return loadAgent();
    })
    .catch((err) => { window.__lastError = String((err && err.stack) || err); console.error(err); })
    .finally(() => {
      inFlight = null;
      timer = setTimeout(refresh, again ? 0 : POLL_MS);
      again = false;
    });
}

async function start() {
  api = window.pywebview.api;
  config = await api.settings();            // before the first build, so the saved layout shows at once
  applyAppearance(config.settings.appearance);
  buildLayout(config.settings.layout);
  drawVoice(voice.snapshot());              // the saved language in the microphones' titles
  refresh();
}

// pywebview adds its api object before the methods on it; "pywebviewready" fires once they are there
let started = false;
function startOnce() { if (!started && window.pywebview?.api?.state) { started = true; start(); } }
window.addEventListener("pywebviewready", startOnce);
startOnce();

// for timeline.js and agent.js

// for timeline.js and agent.js
export { api, button, closePalette, micButton, closeSheet, config, drawSettings, el, field, group, growField, notify, openSettings, openSheet, palette, refresh, saveSettings, select, setSettingsTab, setSheetTitle, sheet, sheetBody, state, toggle, view };
