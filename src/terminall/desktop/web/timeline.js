// terminALL desktop page: the session timeline (t). Asks the bridge for timeline.query() and draws it; keyed nodes keep selection and scroll.
// Text from sessions and terminals is untrusted: it is only ever inserted with textContent.

import { api, button, closePalette, closeSheet, el, openSheet, palette, setSheetTitle, sheet, sheetBody } from "./app.js";

// ------------------------------------------------------------------ session timeline
// Prompts, replies, tool activity and errors of the selected row (or every session), searchable.
// "is:error", "is:prompt", "is:reply", "is:tool", "is:terminal" narrow it to one kind; "is:failed-command" keeps the
// shell commands zsh recorded with a nonzero exit status.
const TIMELINE_RELOAD_MS = 3000;
const KIND_ICON = { prompt: "✉", reply: "◆", tool: "⌘", error: "✗", terminal: "⌨", status: "●", sent: "↵" };
const KIND_FILTERS = [["Errors", "is:error"], ["Prompts", "is:prompt"], ["Replies", "is:reply"], ["Tools", "is:tool"],
                      ["Terminals", "is:terminal"], ["Failed commands", "is:failed-command"]];
const tl = { all: false, query: "", data: null, active: 0, activeId: null, open: new Set(), run: 0, loaded: 0, timer: null,
             signature: "", nodes: new Map() };

async function showTimeline(all, query = "") {
  if (palette.open) closePalette();
  openSheet("timeline");
  Object.assign(tl, { all: !!all, query, data: null, active: 0, activeId: null, run: tl.run + 1, signature: "" });
  tl.open.clear();
  tl.nodes.clear();
  drawTimelineFrame();
  await loadTimeline();
}

function drawTimelineFrame() {
  const box = el("div", "timeline");
  const controls = el("div", "tl-controls");
  const search = el("input", "tl-search");
  search.type = "text";
  search.spellcheck = false;
  search.placeholder = "Search prompts, replies, commands, folders, errors…   is:error · is:prompt · is:tool · is:failed-command";
  search.value = tl.query;
  search.addEventListener("input", () => {
    tl.query = search.value;
    tl.active = 0; tl.activeId = null;
    clearTimeout(tl.timer);
    tl.timer = setTimeout(loadTimeline, 120);
  });
  const scope = el("span", "segmented");
  for (const [label, all] of [["This row", false], ["All sessions", true]]) {
    const b = button(label, () => { tl.all = all; tl.active = 0; tl.activeId = null; loadTimeline(); search.focus(); }, "small scope");
    b.dataset.all = String(all);
    scope.append(b);
  }
  const chips = el("span", "tl-chips");
  for (const [label, token] of KIND_FILTERS) {
    const b = button(label, () => { toggleToken(token); search.value = tl.query; loadTimeline(); search.focus(); }, "small chip");
    b.dataset.token = token;
    chips.append(b);
  }
  controls.append(search, scope, chips);
  box.append(controls, el("div", "tl-meta"), el("div", "tl-notes"), el("ol", "tl-list"));
  sheetBody().replaceChildren(box);
  search.focus();
}

function toggleToken(token) {
  const words = tl.query.split(/\s+/).filter(Boolean);
  tl.query = (words.includes(token) ? words.filter((w) => w !== token) : [...words, token]).join(" ");
  tl.active = 0; tl.activeId = null;
}

async function loadTimeline() {
  const run = ++tl.run;
  const data = await api.timeline(sheet.key, tl.query, tl.all);
  if (run !== tl.run || sheet.mode !== "timeline") return;
  tl.loaded = Date.now();
  const signature = JSON.stringify([tl.all, tl.query, data]);
  if (signature === tl.signature) return;           // unchanged: keep the page as it is (selection, scroll)
  tl.signature = signature;
  tl.data = data;
  if (tl.activeId) {                                  // keep the same entry highlighted after a reload
    const i = data.entries.findIndex((x) => x.id === tl.activeId);
    tl.active = i >= 0 ? i : Math.min(tl.active, data.entries.length - 1);
  }
  drawTimeline();
}

function drawTimeline(scroll = false) {
  const data = tl.data;
  const shown = data.entries.length;
  const sub = `${data.matched} of ${data.total} entries · last ${data.hours} h` + (shown < data.matched ? ` · newest ${shown} shown` : "")
    + " · ↑/↓ · Enter: details · Tab: this row / all · Esc: close";
  setSheetTitle(data.title, sub);
  for (const b of document.querySelectorAll(".timeline .scope")) b.classList.toggle("active", b.dataset.all === String(tl.all));
  const words = tl.query.split(/\s+/);
  for (const b of document.querySelectorAll(".timeline .chip")) b.classList.toggle("active", words.includes(b.dataset.token));

  const meta = document.querySelector(".tl-meta");
  meta.replaceChildren();
  if (data.meta) {
    const m = data.meta;
    const parts = [["Provider", m.provider], ["Session", m.session], ["Project", m.project], ["Folder", m.folder],
                   ["Status", m.status], ["Model", m.model]];
    for (const [k, v] of parts) {
      const item = el("span", "tl-meta-item");
      item.append(el("span", "muted", k + " "), el("span", v ? "" : "t-faint", v || "unknown"));
      meta.append(item);
    }
  }
  const notes = document.querySelector(".tl-notes");
  notes.replaceChildren(...data.notes.map((n) => el("div", "tl-note", n)),
    ...data.missing.map((m) => el("div", "tl-note warn", `No history for ${m.provider} · ${m.session}: ${m.reason}`)));

  // entries are reused by id, so an open one keeps its text selection and the scroll of its output
  const list = document.querySelector(".tl-list");
  const seen = new Set();
  let previous = null;
  data.entries.forEach((x, i) => {
    seen.add(x.id);
    const look = JSON.stringify(x) + (tl.open.has(x.id) ? "|open" : "");
    let node = tl.nodes.get(x.id);
    if (!node || node.look !== look) {
      const li = timelineEntry(x);
      if (node) node.li.replaceWith(li);
      node = { li, look };
      tl.nodes.set(x.id, node);
    }
    node.li.classList.toggle("active", i === tl.active);
    const expected = previous ? previous.nextSibling : list.firstChild;
    if (node.li !== expected) list.insertBefore(node.li, expected);
    previous = node.li;
  });
  for (const [id, node] of tl.nodes) if (!seen.has(id)) { node.li.remove(); tl.nodes.delete(id); }
  let empty = list.querySelector(".empty");
  if (!data.entries.length) {
    if (!empty) { empty = el("li", "empty"); list.append(empty); }
    empty.textContent = data.total ? "Nothing matches the search" : "Nothing recorded in the history window";
  } else if (empty) empty.remove();
  const active = list.querySelector(".active");
  if (scroll && active) active.scrollIntoView({ block: "nearest" });
}

function timelineEntry(x) {
  const li = el("li", `tl-entry kind-${x.kind}` + (tl.open.has(x.id) ? " open" : ""));
  const head = el("div", "tl-head");
  head.append(el("span", "tl-time", x.time), el("span", "tl-provider p-" + (x.provider || "none").toLowerCase(), x.provider || "—"),
    el("span", "tl-session", x.session || "—"), el("span", "tl-project", x.project || "no project"),
    el("span", "tl-icon", KIND_ICON[x.kind] || "•"), el("span", "tl-title", (x.agent ? "⤷ " : "") + x.title));
  if (x.folder) head.append(el("span", "tl-folder", x.folder));
  if (x.status) head.append(el("span", "tl-status" + (x.kind === "error" || x.failed ? " failed" : ""), x.status));
  li.append(head);
  if (tl.open.has(x.id)) {
    const more = el("div", "tl-more");
    const facts = el("div", "tl-facts");
    for (const [k, v] of [["When", x.stamp], ["Provider", x.provider], ["Session", x.session], ["Project", x.project],
                          ["Folder", x.folder], ["Kind", x.kind], ["Tool", x.tool], ["Status", x.status]]) {
      if (!v && (k === "Tool" || k === "Status" || k === "Folder")) continue;
      const f = el("span");
      f.append(el("span", "muted", k + " "), el("span", v ? "" : "t-faint", v || "unknown"));
      facts.append(f);
    }
    more.append(facts);
    if (x.detail) more.append(el("pre", "tl-detail", x.detail));
    if (x.output) {
      more.append(el("div", "tl-label", x.kind === "error" ? "Error output (the end of it)" : "Output"));
      more.append(el("pre", "tl-output", x.output));
    } else if (x.kind === "error") {
      more.append(el("div", "tl-label", "The tool reported a failure without any output."));
    }
    li.append(more);
  }
  // only the head row opens and closes it: clicks and selections inside the details stay there
  head.addEventListener("click", () => {
    tl.active = tl.data.entries.findIndex((e) => e.id === x.id);
    tl.activeId = x.id;
    toggleEntry(x.id);
  });
  return li;
}

function toggleEntry(id, scroll = false) {
  if (tl.open.has(id)) tl.open.delete(id); else tl.open.add(id);
  drawTimeline(scroll);
}

function timelineKey(e) {
  const entries = tl.data ? tl.data.entries : [];
  const move = (step) => {
    if (!entries.length) return;
    tl.active = Math.max(0, Math.min(entries.length - 1, tl.active + step));
    tl.activeId = entries[tl.active].id;
    drawTimeline(true);
  };
  if (e.key === "ArrowDown") { move(1); return true; }
  if (e.key === "ArrowUp") { move(-1); return true; }
  if (e.key === "PageDown") { move(10); return true; }
  if (e.key === "PageUp") { move(-10); return true; }
  if (e.key === "Enter") { if (entries[tl.active]) { tl.activeId = entries[tl.active].id; toggleEntry(tl.activeId, true); } return true; }
  if (e.key === "Tab") { tl.all = !tl.all; tl.active = 0; tl.activeId = null; loadTimeline(); return true; }
  if (e.key === "Escape") {
    if (tl.query) {
      tl.query = ""; document.querySelector(".tl-search").value = ""; tl.active = 0; tl.activeId = null; loadTimeline();
    } else closeSheet();
    return true;
  }
  return false;                                      // everything else types into the search field
}

export { TIMELINE_RELOAD_MS, loadTimeline, showTimeline, timelineKey, tl };
