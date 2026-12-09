// terminALL desktop page: Settings › Dashboard › Tags. Two parts: the tags themselves (create, rename, delete)
// and who has which: every session and terminal with a toggle per tag. Python checks and saves everything;
// this only draws and asks. Tag and session names are user data: they are only ever inserted with textContent.

import { api, button, el, field, group, notify, openSettings, refresh, setSettingsTab, toggle } from "./app.js";
import { tagSaveQueue, tagUses } from "./composer.js";

const SVG = "http://www.w3.org/2000/svg";
const KIND = { claude: "Claude Code", codex: "Codex", terminal: "Terminal" };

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

// The page's state across redraws. Only one tag is renamed, or waits for its delete to be confirmed, at a time.
// spot: the row to bring into view (the Details panel's Edit tags, or the palette, asked for it).
// saves: per row, its saves one at a time and in order (each sends the row's whole list).
const page = { editing: null, confirming: null, error: "", focus: null, busy: false,
               filter: "", closed: false, spot: null, rows: [], tags: [], saves: new Map(), rowErrors: new Map() };

/** Opens Settings › Tags with `key`'s row in view (from the Details panel and the command palette). */
export function openTagSettings(key) {
  page.spot = key || null;
  setSettingsTab("tags");
  openSettings();
}

export async function tagSettings(root) {
  const box = el("div", "tag-settings");
  box.append(el("div", "empty", "Loading…"));
  root.append(box);
  page.editing = page.confirming = null;
  page.error = "";
  page.rowErrors = new Map();
  let data = await api.tag_assignments(page.closed);
  if (page.spot && !data.rows.some((r) => r.key === page.spot)) {      // the row asked for is a closed session
    data = await api.tag_assignments(true);
    page.closed = data.rows.some((r) => r.key === page.spot);
    if (!page.closed) data = await api.tag_assignments(false);
  }
  if (!box.isConnected) return;
  page.tags = data.tags;
  page.rows = data.rows;
  box.replaceChildren(
    el("p", "settings-callout", "Give each session a role, such as release, developer or reviewer, and tell your agents "
                                + "apart at a glance: a session's tags show next to its name in the Sessions table."),
    el("div", "tag-part tag-part-tags"), el("div", "tag-part tag-part-roster"));
  drawTags(box.querySelector(".tag-part-tags"));
  drawRoster(box.querySelector(".tag-part-roster"));
}

// ------------------------------------------------------------------ the tags
function drawTags(part) {
  const create = el("input", "tag-name");
  create.type = "text";
  create.placeholder = "New tag, e.g. release";
  create.maxLength = 32;
  create.setAttribute("aria-label", "New tag name");
  const add = () => change(part, () => api.tag_create(create.value), "create");
  create.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); }
  });
  const error = el("p", "tag-error", page.error);
  error.setAttribute("role", "alert");
  error.hidden = !page.error;
  const adder = el("div", "tag-adder");
  adder.append(create, button("Add tag", add, "primary"));
  const rows = page.tags.map((tag) => tagRow(part, tag));
  part.replaceChildren(group(page.tags.length ? `Tags (${page.tags.length})` : "Tags", adder, ...rows), error);
  const focus = page.focus === "create" ? create : page.focus ? part.querySelector(page.focus) : null;
  if (focus) focus.focus();
  page.focus = null;
}

function tagRow(part, tag) {
  const help = tagUses(tag.count);
  if (page.editing === tag.id) {
    const input = el("input", "tag-name");
    input.type = "text";
    input.value = tag.name;
    input.maxLength = 32;
    input.setAttribute("aria-label", `New name for ${tag.name}`);
    const save = () => change(part, () => api.tag_rename(tag.id, input.value), `[data-tag="${tag.id}"] .tag-rename`);
    const cancel = () => { page.editing = null; page.error = ""; page.focus = `[data-tag="${tag.id}"] .tag-rename`; drawTags(part); };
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
    const remove = button("Delete", () => change(part, () => api.tag_delete(tag.id), "after-delete", tag.id), "danger small");
    const keep = button("Keep it", () => { page.confirming = null; page.focus = `[data-tag="${tag.id}"] .tag-delete`; drawTags(part); }, "small");
    const row = field(tag.name, sure, remove, keep);
    row.dataset.tag = tag.id;
    row.classList.add("confirming");
    queueMicrotask(() => keep.focus());
    return row;
  }
  const rename = button("Rename", () => { page.editing = tag.id; page.confirming = null; page.error = ""; drawTags(part); }, "small tag-rename");
  rename.setAttribute("aria-label", `Rename ${tag.name}`);
  const del = button("Delete", () => { page.confirming = tag.id; page.editing = null; page.error = ""; drawTags(part); }, "small tag-delete");
  del.setAttribute("aria-label", `Delete ${tag.name}`);
  const row = field(tag.name, help, rename, del);
  row.querySelector(".pref-name").replaceChildren(tagChip(tag));
  row.dataset.tag = tag.id;
  return row;
}

/** One change to the tags through Python; both parts are then drawn from what it returns. focus: where the
 *  focus goes after it ("create": the new-tag field; "after-delete": the next tag's Rename, else that field). */
async function change(part, call, focus, deleted = "") {
  if (page.busy) return;
  page.busy = true;
  const next = deleted ? nextTag(part, deleted) : "";
  let result;
  try { result = await call(); } finally { page.busy = false; }
  if (result.error) {
    page.error = result.error;
  } else {
    page.error = "";
    page.editing = page.confirming = null;
    if (deleted) notify(result.removed ? `Tag deleted and taken off ${result.removed} session${result.removed === 1 ? "" : "s"}` : "Tag deleted", "information", 3);
    refresh();                                                        // the dashboard shows the new names at once
  }
  page.focus = focus === "after-delete" ? (next ? `[data-tag="${next}"] .tag-rename` : "create")
    : result.error && focus !== "create" ? null : focus;
  if (!part.isConnected) { if (result.error) notify(result.error, "warning", 6); return; }
  page.tags = result.tags;
  if (deleted && !result.error) for (const row of page.rows) row.on = row.on.filter((id) => id !== deleted);
  drawTags(part);
  const list = document.querySelector(".tag-settings .tag-roster");
  if (list) drawRosterList(list);
}

function nextTag(part, id) {
  const rows = [...part.querySelectorAll("[data-tag]")].map((r) => r.dataset.tag);
  const i = rows.indexOf(id);
  return rows[i + 1] || rows[i - 1] || "";
}

// ------------------------------------------------------------------ who has which
function drawRoster(part) {
  const search = el("input", "tag-filter");
  search.type = "search";
  search.placeholder = "Find a session or terminal";
  search.value = page.filter;
  search.setAttribute("aria-label", "Find a session or terminal");
  const list = el("div", "tag-roster");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", "Sessions and terminals");
  search.addEventListener("input", () => { page.filter = search.value; drawRosterList(list); });
  const closed = toggle(page.closed, async (on) => {
    page.closed = on;
    const data = await api.tag_assignments(on);
    if (!list.isConnected || page.closed !== on) return;
    page.rows = data.rows;
    page.tags = data.tags;
    drawRosterList(list);
  });
  const label = el("label", "tag-closed");
  label.append(closed, el("span", "", "Closed sessions too"));
  const tools = el("div", "tag-roster-tools");
  tools.append(search, label);
  part.replaceChildren(el("h3", "group-title", "Who has which"),
                       el("p", "settings-note", "Click a tag to put it on a session or terminal, and again to take it off. "
                                                + "Each click is saved right away."),
                       tools, list);
  drawRosterList(list);
}

function drawRosterList(list) {
  const words = page.filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = page.rows.filter((r) => {
    const text = `${r.name} ${KIND[r.kind] || r.kindLabel} ${r.project} ${r.where}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const items = shown.map((row) => rosterRow(row));
  if (!page.rows.length) items.push(el("div", "tag-roster-empty", "No session or terminal is open right now."));
  else if (!shown.length) items.push(el("div", "tag-roster-empty", `Nothing matches “${page.filter.trim()}”.`));
  list.replaceChildren(...items);
  if (page.spot) {
    const spot = items.find((r) => r.dataset.key === page.spot);
    page.spot = null;
    if (spot) {
      spot.classList.add("spot");
      spot.scrollIntoView({ block: "center" });
      const first = spot.querySelector(".tag-toggle");
      if (first) first.focus({ preventScroll: true });
    }
  }
}

function rosterRow(row) {
  const item = el("div", "tag-roster-row" + (row.live ? "" : " closed"));
  item.setAttribute("role", "listitem");
  item.dataset.key = row.key;
  const who = el("div", "tag-who");
  const name = el("div", "tag-who-name");
  name.append(el("span", `tag-kind k-${row.kind}`, KIND[row.kind] || row.kindLabel), el("span", "tag-who-title", row.name));
  const where = [row.project, row.where, row.live ? "" : "closed"].filter(Boolean);
  who.append(name, el("div", "tag-who-sub", where.join(", ")));
  if (!row.durable) who.append(el("div", "tag-who-note", "Its tags last until terminALL closes: this shell can't be recognised after a restart."));
  const error = page.rowErrors.get(row.key);
  if (error) {
    const note = el("div", "tag-row-error", error);
    note.setAttribute("role", "alert");
    who.append(note);
  }
  const pills = el("div", "tag-pills");
  pills.setAttribute("role", "group");
  pills.setAttribute("aria-label", `Tags of ${row.name}`);
  if (!page.tags.length) pills.append(el("span", "tag-pills-empty", "Add a tag above first"));
  for (const tag of page.tags) {
    const on = row.on.includes(tag.id);
    const pill = el("button", `tag-toggle t-tag-${tag.tone || 0}` + (on ? " on" : ""));
    pill.type = "button";
    pill.dataset.tag = tag.id;
    pill.setAttribute("aria-pressed", String(on));
    pill.title = on ? `Take “${tag.name}” off ${row.name}` : `Put “${tag.name}” on ${row.name}`;
    if (on) pill.append(checkIcon());
    pill.append(el("span", "", tag.name));
    pill.addEventListener("click", () => flip(row, tag.id));
    pills.append(pill);
  }
  item.append(who, pills);
  return item;
}

/** Puts a tag on a row or takes it off: drawn at once, saved after that row's earlier saves. The row and the owner
 *  are the ones the list was drawn with: Python refuses if the row now names another shell or window. */
async function flip(row, tagId) {
  const before = row.on;
  const order = page.tags.map((t) => t.id);
  const next = before.includes(tagId) ? before.filter((id) => id !== tagId) : [...before, tagId];
  row.on = order.filter((id) => next.includes(id));
  count(tagId, row.on.includes(tagId) ? 1 : -1);
  page.rowErrors.delete(row.key);
  redrawRow(row, tagId);
  if (!page.saves.has(row.key)) {
    const { key, owner } = row;
    page.saves.set(key, tagSaveQueue((ids) => api.session_tags_save(key, owner, ids)));
  }
  const result = await page.saves.get(row.key)(row.on);
  if (result.error) {
    page.rowErrors.set(row.key, result.error);
    count(tagId, row.on.includes(tagId) ? -1 : 1);
    row.on = before;
    if (!redrawRow(row, tagId)) notify(result.error, "warning", 6);
    return;
  }
  refresh();                                                          // the Sessions table shows it at once
}

function count(tagId, step) {
  const tag = page.tags.find((t) => t.id === tagId);
  if (tag) tag.count = Math.max(0, tag.count + step);
  const help = document.querySelector(`.tag-settings .tag-part-tags [data-tag="${tagId}"]:not(.confirming) .pref-help`);
  if (help && tag) help.textContent = tagUses(tag.count);
}

/** Draws one row again where it is, keeping the focus on the tag just clicked. False when it isn't shown. */
function redrawRow(row, tagId) {
  const list = document.querySelector(".tag-settings .tag-roster");
  const old = list && [...list.children].find((r) => r.dataset.key === row.key);
  if (!old) return false;
  const fresh = rosterRow(row);
  const focused = old.contains(document.activeElement);
  old.replaceWith(fresh);
  const pill = [...fresh.querySelectorAll(".tag-toggle")].find((p) => p.dataset.tag === tagId);
  if (pill && focused) pill.focus({ preventScroll: true });
  return true;
}
