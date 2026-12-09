// terminALL desktop page: session tags. The tag menu of one row, opened from its Tags cell, the e key, the Details
// panel or the command palette, and Settings › Dashboard › Tags. Python checks and saves everything; this only
// draws and asks. Tag names are typed by the user: they are only ever inserted with textContent.

import { api, button, el, field, group, notify, openSettings, refresh, setSettingsTab, view } from "./app.js";
import { tagMenuItems, tagSaveQueue, tagUses } from "./composer.js";

const SVG = "http://www.w3.org/2000/svg";

/** A tag as a coloured chip (the same look as in the Sessions table). */
export function tagChip(tag) {
  return el("span", `t-tag t-tag-${tag.tone || 0}`, tag.name);
}

function checkIcon() {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("tag-check");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M3.5 8.5l3 3 6-7");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

// ------------------------------------------------------------------ the tag menu of one row
// Its row key and owner are taken when it opens, before anything is awaited: every save goes to that row, never
// to the row selected later (and Python checks the owner again, so a terminal replaced meanwhile isn't tagged).
// A click on a tag puts it on the row or takes it off at once; the saves go one at a time, in order.
const menu = { token: 0, box: null, data: null, on: new Set(), items: [], active: 0, error: "", save: null,
               pending: 0, restore: null, outside: null };

/** Opens the menu for a row (the selected one by default), under `anchor` (its Tags cell by default). */
export async function openTagMenu(key = view.selected, anchor = null) {
  if (!key) { notify("Select a row first", "warning", 3); return; }
  closeTagMenu(false);
  const token = ++menu.token;
  const restore = document.activeElement;
  const data = await api.session_tags(key);
  if (token !== menu.token) return;                       // opened again meanwhile
  if (data.error) { notify(data.error, "warning", 5); return; }
  const owner = data.owner;
  Object.assign(menu, { data, on: new Set(data.tags.filter((t) => t.on).map((t) => t.id)), active: 0, error: "",
                        pending: 0, restore, save: tagSaveQueue((ids) => api.session_tags_save(key, owner, ids)) });
  build(anchor && anchor.isConnected ? anchor : anchorFor(key));
}

/** Closes the menu; with refocus, the element that had the focus before it opened gets it back. */
export function closeTagMenu(refocus = true) {
  if (!menu.box) return false;
  menu.box.remove();
  document.removeEventListener("mousedown", menu.outside, true);
  menu.box = null;
  menu.data = null;
  menu.token++;
  if (refocus && menu.restore && menu.restore.isConnected) menu.restore.focus();
  return true;
}

export const tagMenuOpen = () => menu.box !== null;

/** After each redraw of the dashboard: a menu whose row is no longer listed closes. */
export function keepTagMenu(keys) {
  if (menu.data && !keys.includes(menu.data.key)) closeTagMenu(false);
}

function anchorFor(key) {
  const row = [...document.querySelectorAll("#sessions-table tbody tr")].find((tr) => tr.dataset.key === key);
  const cell = row && row.querySelector('td[data-col="tags"]');
  if (cell && !cell.classList.contains("hidden") && cell.getBoundingClientRect().width) return cell;
  const details = document.querySelector("#panel-details .panel-action");
  if (details && !details.hidden) return details;
  return document.querySelector("#panel-sessions .panel-head") || document.body;
}

function build(anchor) {
  const data = menu.data;
  const box = el("div", "tag-menu");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", `Tags of ${data.name}`);
  const head = el("div", "tag-menu-head");
  head.append(el("span", "tag-menu-title", data.name));
  const manage = button("Manage tags", () => { closeTagMenu(false); setSettingsTab("tags"); openSettings(); }, "small tag-menu-manage");
  head.append(manage);
  const input = el("input", "tag-menu-input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.maxLength = 32;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", "tag-menu-list");
  input.setAttribute("aria-label", "Find or create a tag");
  const list = el("ul", "tag-menu-list");
  list.id = "tag-menu-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-multiselectable", "true");
  list.setAttribute("aria-label", `Tags of ${data.name}`);
  const error = el("div", "tag-menu-error");
  error.setAttribute("role", "alert");
  const foot = el("div", "tag-menu-foot", "↑/↓ choose · Enter: add or remove · Esc: close");
  if (!data.durable) foot.append(el("div", "tag-menu-note", "This shell can't be recognised after terminALL restarts: its tags last until then."));
  box.append(head, input, list, error, foot);
  document.body.append(box);
  menu.box = box;

  input.addEventListener("input", () => { menu.active = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();                                   // the dashboard's keys wait while the menu is open
    if (e.isComposing || e.keyCode === 229) return;
    const n = menu.items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (n) menu.active = (menu.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (menu.items[menu.active]) choose(menu.items[menu.active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeTagMenu(true);
    } else if (e.key === "Tab") {
      closeTagMenu(false);
    }
  });
  menu.outside = (e) => { if (menu.box && !menu.box.contains(e.target)) closeTagMenu(false); };
  document.addEventListener("mousedown", menu.outside, true);

  place(box, anchor);
  draw();
  input.focus();
}

function place(box, anchor) {
  const r = anchor.getBoundingClientRect();
  const width = Math.min(300, window.innerWidth - 16);
  box.style.width = width + "px";
  box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + "px";
  const below = window.innerHeight - r.bottom;
  if (below >= 260 || below >= r.top) {
    box.style.top = Math.round(r.bottom + 4) + "px";
    box.style.maxHeight = Math.max(160, below - 16) + "px";
  } else {
    box.style.bottom = Math.round(window.innerHeight - r.top + 4) + "px";
    box.style.maxHeight = Math.max(160, r.top - 16) + "px";
  }
}

function draw() {
  if (!menu.box) return;
  const input = menu.box.querySelector(".tag-menu-input");
  const list = menu.box.querySelector(".tag-menu-list");
  input.placeholder = menu.data.tags.length ? "Find or create a tag…" : "Name a role, e.g. release or developer";
  menu.items = tagMenuItems(menu.data.tags, input.value);
  menu.active = Math.min(menu.active, Math.max(0, menu.items.length - 1));
  list.replaceChildren(...menu.items.map((item, i) => {
    const li = el("li", "tag-menu-item" + (i === menu.active ? " active" : ""));
    li.id = "tag-menu-item-" + i;
    li.setAttribute("role", "option");
    if (item.kind === "tag") {
      const on = menu.on.has(item.tag.id);
      li.classList.toggle("on", on);
      li.setAttribute("aria-selected", String(on));
      const mark = el("span", "tag-menu-mark");
      if (on) mark.append(checkIcon());
      li.append(mark, tagChip(item.tag), el("span", "tag-menu-count", item.tag.count ? String(item.tag.count) : ""));
      li.title = `${item.tag.name}: ${tagUses(item.tag.count)}`;
    } else {
      li.classList.add("create");
      li.setAttribute("aria-selected", "false");
      li.append(el("span", "tag-menu-mark", "+"), el("span", "tag-menu-create", "Create "), tagChip({ name: item.name, tone: 0 }));
    }
    li.addEventListener("mousedown", (e) => { e.preventDefault(); menu.active = i; choose(item); });
    return li;
  }));
  if (!menu.items.length) {
    list.append(el("li", "tag-menu-empty", menu.data.tags.length ? "No tag matches"
      : "No tags yet. Give this row a role: type a name such as release or developer, then press Enter."));
  }
  input.setAttribute("aria-activedescendant", menu.items.length ? "tag-menu-item-" + menu.active : "");
  const active = list.querySelector(".active");
  if (active) active.scrollIntoView({ block: "nearest" });
  const error = menu.box.querySelector(".tag-menu-error");
  error.textContent = menu.error;
  error.hidden = !menu.error;
}

async function choose(item) {
  if (item.kind === "create") { await create(item.name); return; }
  const next = new Set(menu.on);
  if (next.has(item.tag.id)) next.delete(item.tag.id);
  else next.add(item.tag.id);
  await save(next);
}

/** Puts the new list on the row at once (drawn right away), then saves it after the saves before it. */
async function save(next, failed = "") {
  const token = menu.token;
  for (const tag of menu.data.tags) {                      // its count follows at once, like its check mark
    tag.count = Math.max(0, (tag.count || 0) + (next.has(tag.id) ? 1 : 0) - (menu.on.has(tag.id) ? 1 : 0));
  }
  menu.on = next;
  menu.error = "";
  menu.pending++;
  draw();
  const result = await menu.save([...next]);
  if (token !== menu.token) {                              // the menu closed meanwhile: the save still happened
    if (result.error) notify(failed + result.error, "warning", 6);
    else refresh();
    return;
  }
  menu.pending--;
  if (result.error) {
    menu.error = failed + result.error;
    const fresh = await api.session_tags(menu.data.key);   // show what is really saved
    if (token === menu.token && !fresh.error) {
      menu.data.tags = fresh.tags;
      menu.on = new Set(fresh.tags.filter((t) => t.on).map((t) => t.id));
    }
  } else if (!menu.pending) {
    menu.on = new Set(result.on);                          // the last save's answer is what the row has now
  }
  draw();
  refresh();
}

async function create(name) {
  const token = menu.token;
  const result = await api.tag_create(name);
  if (token !== menu.token) return;
  if (result.error) { menu.error = result.error; draw(); return; }
  const on = new Set(menu.data.tags.filter((t) => menu.on.has(t.id)).map((t) => t.id));
  menu.data.tags = result.tags.map((t) => ({ ...t, on: on.has(t.id) }));
  menu.box.querySelector(".tag-menu-input").value = "";
  menu.active = Math.max(0, menu.data.tags.findIndex((t) => t.id === result.id));
  await save(new Set([...menu.on, result.id]), `“${name}” was created, but it couldn't be put on this row: `);
}

// ------------------------------------------------------------------ Settings › Tags
// Drawn from what Python returns after each change. Only one tag is renamed, or waits for its delete to be
// confirmed, at a time; focus goes back to where the change was made.
const page = { editing: null, confirming: null, error: "", focus: null, busy: false };

export async function tagSettings(root) {
  const box = el("div", "tag-settings");
  box.append(el("div", "empty", "Loading…"));
  root.append(box);
  page.editing = page.confirming = null;
  page.error = "";
  const data = await api.tags_view();
  if (box.isConnected) drawTagSettings(box, data.tags);
}

function drawTagSettings(box, tags) {
  const create = el("input", "tag-name");
  create.type = "text";
  create.placeholder = "release, developer…";
  create.maxLength = 32;
  create.setAttribute("aria-label", "New tag name");
  create.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); change(box, () => api.tag_create(create.value), "create"); }
  });
  const add = button("Add tag", () => change(box, () => api.tag_create(create.value), "create"), "primary");
  const error = el("p", "tag-error", page.error);
  error.setAttribute("role", "alert");
  error.hidden = !page.error;
  const rows = tags.map((tag) => tagRow(box, tag));
  const list = rows.length ? group(`Tags (${tags.length})`, ...rows)
    : group("Tags", Object.assign(el("div", "group-wide muted"), { textContent: "No tags yet. Add one above." }));
  box.replaceChildren(
    el("p", "settings-callout", "Tags give each session a role, such as release, developer or reviewer, so you can tell "
                                + "your agents apart at a glance. Put one on a row by clicking its Tags cell in the Sessions "
                                + "table, or select the row and press e: you can create tags there too."),
    group("New tag", field("Name", "Up to 32 characters. Names are unique, whatever their case.", create, add)),
    error, list,
    el("p", "settings-note", "Renaming or deleting a tag here changes every session it is on."));
  const focus = page.focus === "create" ? create : page.focus ? box.querySelector(page.focus) : null;
  if (focus) focus.focus();
  page.focus = null;
}

function tagRow(box, tag) {
  const help = tagUses(tag.count);
  if (page.editing === tag.id) {
    const input = el("input", "tag-name");
    input.type = "text";
    input.value = tag.name;
    input.maxLength = 32;
    input.setAttribute("aria-label", `New name for ${tag.name}`);
    const save = () => change(box, () => api.tag_rename(tag.id, input.value), `[data-tag="${tag.id}"] .tag-rename`);
    const cancel = () => { page.editing = null; page.error = ""; page.focus = `[data-tag="${tag.id}"] .tag-rename`; reload(box); };
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); save(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }   // Settings stays open
    });
    const row = field(tag.name, help, input, button("Save", save, "primary small"), button("Cancel", cancel, "small"));
    row.dataset.tag = tag.id;
    queueMicrotask(() => { input.focus(); input.select(); });
    return row;
  }
  if (page.confirming === tag.id) {
    const sure = tag.count ? `Delete “${tag.name}”? It is ${help}; it will be taken off them.` : `Delete “${tag.name}”?`;
    const remove = button("Delete", () => change(box, () => api.tag_delete(tag.id), "after-delete", tag.id), "danger small");
    const keep = button("Keep it", () => { page.confirming = null; page.focus = `[data-tag="${tag.id}"] .tag-delete`; reload(box); }, "small");
    const row = field(tag.name, sure, remove, keep);
    row.dataset.tag = tag.id;
    row.classList.add("confirming");
    queueMicrotask(() => keep.focus());
    return row;
  }
  const rename = button("Rename", () => { page.editing = tag.id; page.confirming = null; page.error = ""; reload(box); }, "small tag-rename");
  rename.setAttribute("aria-label", `Rename ${tag.name}`);
  const del = button("Delete", () => { page.confirming = tag.id; page.editing = null; page.error = ""; reload(box); }, "small tag-delete");
  del.setAttribute("aria-label", `Delete ${tag.name}`);
  const row = field(tag.name, help, rename, del);
  row.querySelector(".pref-name").replaceChildren(tagChip(tag));
  row.dataset.tag = tag.id;
  return row;
}

async function reload(box) {
  const data = await api.tags_view();
  if (box.isConnected) drawTagSettings(box, data.tags);
}

/** One change through Python; the page then shows the list Python returns. focus: where focus goes after it
 *  ("create": the new-tag field; "after-delete": the next tag's Rename, else the new-tag field). */
async function change(box, call, focus, deleted = "") {
  if (page.busy) return;
  page.busy = true;
  const next = deleted ? nextTag(box, deleted) : "";
  let result;
  try { result = await call(); } finally { page.busy = false; }
  if (result.error) {
    page.error = result.error;
    if (!box.isConnected) notify(result.error, "warning", 6);
  } else {
    page.error = "";
    page.editing = page.confirming = null;
    if (deleted) notify(result.removed ? `Tag deleted and taken off ${result.removed} session${result.removed === 1 ? "" : "s"}` : "Tag deleted", "information", 3);
    refresh();                                                        // the dashboard shows the new names at once
  }
  page.focus = focus === "after-delete" ? (next ? `[data-tag="${next}"] .tag-rename` : "create")
    : result.error && focus !== "create" ? null : focus;
  if (box.isConnected) drawTagSettings(box, result.tags);
}

function nextTag(box, id) {
  const rows = [...box.querySelectorAll("[data-tag]")].map((r) => r.dataset.tag);
  const i = rows.indexOf(id);
  return rows[i + 1] || rows[i - 1] || "";
}

