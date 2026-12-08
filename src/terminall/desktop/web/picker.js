// A small searchable list opened from a composer (Project, Saved prompts): type to narrow it, ↑/↓ to
// choose, Enter to pick, Esc to close. Closing gives the focus back to the composer. Picking only hands
// the choice to the caller (which inserts or stages text): nothing is drafted or sent from here.
// Labels come from session data and saved entries: only ever inserted as text.

import { rank } from "./fuzzy.js";

let current = null;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Opens the picker above `anchor`. items: [{label, sub}]; onPick(item) runs after it closes;
 *  restore: the element that gets the focus back when it closes without a pick. */
export function openPicker({ anchor, title, items, empty = "Nothing matches", onPick, restore }) {
  closePicker(false);
  const box = make("div", "picker");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", title);
  const input = make("input", "picker-input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = `${title} — type to search`;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-controls", "picker-list");
  const list = make("ul", "picker-list");
  list.id = "picker-list";
  list.setAttribute("role", "listbox");
  const hint = make("div", "picker-hint", "↑/↓ choose · Enter: pick · Esc: back to the field");
  box.append(make("div", "picker-title", title), input, list, hint);
  document.body.append(box);
  const state = { box, input, list, items, shown: [], active: 0, onPick, restore };
  current = state;

  const draw = () => {
    state.shown = rank(input.value, items, (x) => x.label, (x) => [x.sub || ""], 50).map((r) => r.item);
    state.active = Math.min(state.active, Math.max(0, state.shown.length - 1));
    list.replaceChildren(...state.shown.map((item, i) => {
      const li = make("li", "picker-item" + (i === state.active ? " active" : ""));
      li.id = "picker-item-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === state.active));
      li.append(make("span", "picker-label", item.label), make("span", "picker-sub", item.sub || ""));
      li.addEventListener("mousedown", (e) => { e.preventDefault(); state.active = i; pick(); });
      return li;
    }));
    if (!state.shown.length) list.append(make("li", "picker-empty", empty));
    input.setAttribute("aria-activedescendant", state.shown.length ? "picker-item-" + state.active : "");
    const on = list.querySelector(".active");
    if (on) on.scrollIntoView({ block: "nearest" });
  };
  const pick = () => {
    const item = state.shown[state.active];
    if (!item) return;
    closePicker(false);
    onPick(item);
  };
  input.addEventListener("input", () => { state.active = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();                   // the page's own keys (Esc closes the chat, i, /…) wait
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = state.shown.length;
      if (n) state.active = (state.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick();
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      closePicker(true);
    }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (current === state && !box.contains(document.activeElement)) closePicker(false); }, 0));

  const r = anchor.getBoundingClientRect();
  const width = Math.min(460, window.innerWidth - 16);
  box.style.width = width + "px";
  box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + "px";
  box.style.bottom = Math.max(8, window.innerHeight - r.top + 6) + "px";
  draw();
  input.focus();
}

/** Closes the picker; with refocus, the composer it was opened from gets the focus back. */
export function closePicker(refocus = true) {
  const state = current;
  if (!state) return false;
  current = null;
  state.box.remove();
  if (refocus && state.restore && state.restore.isConnected) state.restore.focus();
  return true;
}

export const pickerOpen = () => current !== null;
