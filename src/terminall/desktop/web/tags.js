// terminALL desktop page: session tags. The tag picker of one row (from the Details panel's Tags button or the
// command palette) and Settings › Dashboard › Tags. Python checks and saves everything; this only draws and asks.
// Tag names are typed by the user: they are only ever inserted with textContent.

import { api, button, closeSheet, el, field, group, notify, openSettings, openSheet, refresh, setSettingsTab,
         setSheetTitle, sheet, sheetBody, view } from "./app.js";
import { saveTagsFor, tagUses } from "./composer.js";

// ------------------------------------------------------------------ the picker of one row
// Its row key and owner are taken when it opens, before anything is awaited: a row selected meanwhile, or a
// terminal replaced by another on the same tty, never gets these tags (Python checks the owner again).
const picker = { token: 0, data: null, saving: false, status: null, list: null };

export async function showTags() {
  const key = view.selected;
  if (!key) { notify("Select a row first", "warning", 3); return; }
  const token = ++picker.token;
  const before = sheet.mode;
  const data = await api.session_tags(key);
  if (token !== picker.token || sheet.mode !== before) return;      // asked again, or another view opened meanwhile
  if (data.error) { notify(data.error, "warning", 5); return; }
  openSheet("tags", key);
  picker.data = { ...data, token };
  picker.saving = false;
  drawPicker();
}

function drawPicker() {
  const data = picker.data;
  setSheetTitle(`Tags · ${data.name}`, data.tags.length ? "Space: check · ⌘Enter: save · Esc: close" : "Esc: close");
  const box = el("div", "tag-picker");
  if (!data.tags.length) {
    box.append(el("p", "muted", "There are no tags yet. Create them in Settings › Tags, then come back to put them on this row."),
               button("Open Tags settings", openTagSettings, "primary"));
    sheetBody().replaceChildren(box);
    box.querySelector("button").focus();
    return;
  }
  const list = el("fieldset", "tag-checklist");
  list.append(el("legend", "", `Tags on ${data.name}`));
  for (const tag of data.tags) {
    const row = el("label", "tag-option");
    const box = el("input");
    box.type = "checkbox";
    box.value = tag.id;
    box.checked = tag.on;
    row.append(box, el("span", "tag-chip", tag.name));
    list.append(row);
  }
  const status = el("div", "tag-status");
  status.setAttribute("aria-live", "polite");
  const actions = el("div", "tag-actions");
  actions.append(button("Save", () => savePicker(), "primary"), button("Cancel", () => closeSheet()),
                 button("Manage tags…", openTagSettings, "tag-manage"));
  box.append(list);
  if (!data.durable) {
    box.append(el("p", "settings-note", "terminALL can't recognise this shell or Codex window again after it restarts, "
                                        + "so its tags last until terminALL closes."));
  }
  box.append(status, actions);
  sheetBody().replaceChildren(box);
  picker.list = list;
  picker.status = status;
  list.querySelector("input").focus();
}

function openTagSettings() {
  closeSheet();
  setSettingsTab("tags");
  openSettings();
}

export async function savePicker() {
  if (sheet.mode !== "tags" || !picker.data || picker.saving) return;
  const ids = [...picker.list.querySelectorAll("input:checked")].map((box) => box.value);
  picker.saving = true;
  picker.status.textContent = "Saving…";
  const { result, shown } = await saveTagsFor(picker.data, ids, (key, owner, list) => api.session_tags_save(key, owner, list),
                                              (token) => sheet.mode === "tags" && picker.data && picker.data.token === token);
  if (shown) picker.saving = false;
  if (result.error) {
    if (shown) picker.status.textContent = result.error;
    else notify(result.error, "warning", 6);
    return;
  }
  notify(`${result.name}: ${result.names.length ? "tagged " + result.names.join(", ") : "no tags"}`, "information", 3);
  if (shown) closeSheet();
  refresh();
}

/** Keys while the picker is open: checkboxes and buttons keep theirs (Space checks, Tab moves). */
export function tagsKey(e) {
  if (e.key === "Escape") { closeSheet(); return true; }
  return false;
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
    group("New tag", field("Name", "Up to 32 characters. Names are unique, whatever their case.", create, add)),
    error, list,
    el("p", "settings-note", "Put tags on a row from the Details panel's Tags button, or with “Tags of the selected row” "
                             + "in the command palette (⌘K). Renaming or deleting a tag here changes every session it is on."));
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

