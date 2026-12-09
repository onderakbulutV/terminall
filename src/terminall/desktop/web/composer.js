// The desktop composers' rules, without the page: how tall a growing field gets, what its counter says,
// which keys submit, and how one submission at a time is let through. Tested by tests/js/composer.test.mjs.

export const GROW_CAP = 240;          // px: a composer grows with its text up to this, then scrolls inside

/** The height a growing textarea takes for its content, and whether it scrolls inside. */
export function fitHeight(scrollHeight, cap = GROW_CAP) {
  return { height: Math.min(scrollHeight, cap), scroll: scrollHeight > cap };
}

/** The counter under a request: "n / max", and whether it is over. */
export function counter(text, max) {
  const n = String(text || "").trim().length;
  return { text: `${n.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}`, over: n > max };
}

/** Why a request can't be drafted as it is ("" when it can). */
export function requestProblem(text, max) {
  const t = String(text || "").trim();
  if (!t) return "Write a request first";
  if (t.length > max) {
    return `The request is ${t.length.toLocaleString("en-US")} characters; the limit is ${max.toLocaleString("en-US")}. `
      + "Shorten it, or split it into two requests.";
  }
  return "";
}

/** ⌘Enter, and not while an input method is composing (its Enter picks a candidate). */
export const isSubmitKey = (e) => Boolean(e.metaKey && e.key === "Enter" && !e.isComposing && e.keyCode !== 229);

/** fn, let through once at a time: a call while one is still on its way returns null and does nothing. */
export function oneAtATime(fn) {
  let busy = false;
  const guarded = async (...args) => {
    if (busy) return null;
    busy = true;
    try {
      return await fn(...args);
    } finally {
      busy = false;
    }
  };
  guarded.busy = () => busy;
  return guarded;
}

/** Whether the field may be emptied after a request was drafted: only if it still holds what was sent
 *  (text typed while the drafting ran stays). */
export const clearAfter = (sent, now) => String(now || "").trim() === String(sent || "").trim();

export const DRAFT_PATIENCE = 30000;  // ms: a request whose drafting stopped without an outcome is let go then

/** What a request being drafted ({id, text, since}; id null until the bridge has taken it) comes to by
 *  the chat's latest data: "wait" while its own outcome (data.drafted[id]) isn't known, "clear" when it
 *  worked and the field still holds what was sent (`current`), "keep" when it failed, the field changed
 *  meanwhile, or drafting stopped and no outcome came within `patience` of sending (the request then
 *  stays to be sent again). */
export function draftSettlement(pending, data, current, now, patience = DRAFT_PATIENCE) {
  const outcome = pending.id && data && data.drafted ? data.drafted[pending.id] : null;
  if (!outcome) {
    if (pending.id === null || (data && data.drafting) || now - pending.since < patience) return "wait";
    return "keep";
  }
  return outcome.ok && clearAfter(pending.text, current) ? "clear" : "keep";
}

// ------------------------------------------------------------------ the message field (a row's session or terminal)

/** Sends the field's text to the row `key`, and empties the field afterwards only if the bridge says so
 *  and the field still holds what was sent (a draft typed while it was on its way stays). */
export async function sendFrom(field, key, send) {
  const text = field.value;
  const result = await send(key, text);
  if (result && result.clear && clearAfter(text, field.value)) field.value = "";
  return result;
}

/** Stages a saved entry for the row `key` (the one selected when it was asked for, not whichever is
 *  selected once the check comes back) and binds what comes back to that same row: {error} or
 *  {key, text, target}. */
export async function stageFor(key, stage) {
  const r = await stage(key);
  return r && r.error ? r : { ...r, key };
}

/** Why the message field can't be sent to `selected` ("" when it can): text staged from the Library
 *  goes only to the row it was checked for, while it is still in the field as it was put there. */
export function stagedProblem(staged, value, selected) {
  if (staged && value === staged.text && selected !== staged.key) {
    return `This was prepared for ${staged.target} — select that row again, or clear the field`;
  }
  return "";
}

// ------------------------------------------------------------------ the replies view's composer

/** What a key does in the replies view. In the composer (`inComposer`), every key but Esc and Tab is the
 *  field's or the button's own ("y", Enter and the arrows type, add a line or move the cursor). In the
 *  history, "y" closes the view as before and the arrows scroll it. Tab moves the focus within the view.
 *  ⌘Enter (send) is decided elsewhere, with isSubmitKey. An input method composing keeps every key. */
export function repliesKey(e, inComposer) {
  if (e.isComposing || e.keyCode === 229) return "pass";
  if (e.key === "Escape") return "close";
  if (e.key === "Tab") return "tab";
  if (inComposer) return "pass";
  return e.key === "y" ? "close" : "pass";
}

const asOneLine = (text) => String(text || "").replace(/[\r\n\t]/g, " ").trim();

/** The text to give back to a reply that couldn't be sent: the original (line breaks and all) when the
 *  bridge's one-line copy is that text, else the copy. */
export const restoredText = (original, restored) =>
  original && asOneLine(original) === asOneLine(restored) ? original : restored;

/** A draft after text comes back to it: it takes the text only if it is empty (what was typed meanwhile stays). */
export const keepNewer = (current, restored) => (String(current || "").trim() ? current : restored);

// ------------------------------------------------------------------ pickers (projects, saved prompts)

/** Projects for the Project picker: each with the text it puts in a request. Two repositories with the
 *  same name are told apart by their folder, in the list and in that text; routing still asks which
 *  one is meant when a request names only the shared name. */
export function projectChoices(projects) {
  const names = new Map();
  for (const p of projects || []) names.set(p.name, (names.get(p.name) || 0) + 1);
  return (projects || []).map((p) => {
    const duplicate = names.get(p.name) > 1;
    return { ...p, label: p.name, sub: p.path + (duplicate ? " · same name as another repository" : ""), duplicate,
             reference: duplicate ? `${p.name} (${p.path})` : p.name };
  });
}

/** `text` put into `value` in place of [start, end), with a space on each side where the neighbours
 *  aren't one already. Returns the new value and where the cursor goes (after what was put in). */
export function insertText(value, start, end, text) {
  const before = value.slice(0, start), after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = !after || !/^[\s.,;:!?)]/.test(after) ? " " : "";
  const out = before + lead + text + trail + after;
  return { value: out, cursor: (before + lead + text + trail).length };
}

/** The saved entries that fit the selected row: prompts for a Claude Code or Codex session, commands
 *  for a terminal (both with no row). Chains make cards in General Agent Chat, never a message. */
export function promptChoices(entries, rowKind) {
  const fits = rowKind === "terminal" ? ["command"] : rowKind === "session" ? ["prompt"] : ["prompt", "command"];
  return (entries || []).filter((e) => fits.includes(e.kind)).map((e) => ({
    ...e, label: e.name, sub: [e.kind, e.params.length ? `asks for ${e.params.map((p) => p.name).join(", ")}` : "", e.description || ""]
      .filter(Boolean).join(" · ") }));
}

/** The answer view's two steps: the first pick of a choice arms it, the same pick again (same choice, text
 *  and question) sends it. A choice terminALL can't pick (some Codex choices) is never armed, and nothing is
 *  sent again while an answer to the same question is on its way. `state`: { armed, sending }; `pick`:
 *  { row, text, fingerprint, available }. Returns { action: "unavailable" | "sending" | "arm" | "send", armed }. */
export function pickAnswer(state, pick) {
  if (!pick.available) return { action: "unavailable", armed: null };
  if (state.sending && state.sending === pick.fingerprint) return { action: "sending", armed: null };
  const a = state.armed;
  if (a && a.row === pick.row && a.text === pick.text && a.fingerprint === pick.fingerprint) return { action: "send", armed: null };
  return { action: "arm", armed: { row: pick.row, text: pick.text, fingerprint: pick.fingerprint } };
}

/** The saves of one tag menu, one at a time and in the order they were made: each sends the whole list of
 *  tags as it was right after that click, so a slow earlier save can't land after a later one. `save(ids)`
 *  is the bridge call with the row and owner taken when the menu opened. Returns enqueue(ids) -> promise. */
export function tagSaveQueue(save) {
  let last = Promise.resolve();
  return (ids) => {
    const list = [...ids];
    const run = last.then(() => save(list)).then((r) => r || { error: "The tags couldn't be saved." },
                                                 () => ({ error: "The tags couldn't be saved." }));
    last = run;
    return run;
  };
}

/** What the tag menu lists for what was typed: the tags whose name contains it (all of them when nothing is
 *  typed), then "Create" when the text, trimmed, isn't already a tag's name in any case. */
export function tagMenuItems(tags, query) {
  const text = String(query || "").replace(/\s+/g, " ").trim();
  const low = text.toLowerCase();
  const items = tags.filter((t) => !low || t.name.toLowerCase().includes(low)).map((t) => ({ kind: "tag", tag: t }));
  if (text && !tags.some((t) => t.name.toLowerCase() === low)) items.push({ kind: "create", name: text.slice(0, 32) });
  return items;
}

/** How many sessions a tag is on, in words ("on 2 sessions", "not on any session"). */
export const tagUses = (count) => (count > 0 ? `on ${count} session${count === 1 ? "" : "s"}` : "not on any session");
