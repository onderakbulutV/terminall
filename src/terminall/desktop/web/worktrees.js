// terminALL desktop page: Create worktree and open session (from the command palette). The form starts from
// the row that was selected when it opened: its key is taken before anything is awaited, so selecting another
// row afterwards never changes what the form creates. Python checks every field, creates the checkout and
// opens the session; this only draws, asks and follows the answer. Paths and names are user data: textContent.

import { api, button, closeSheet, el, notify, openSheet, setSheetTitle, sheet, sheetBody, view } from "./app.js";

const POLL_MS = 400;
// token: this opening of the form (a later opening ignores answers meant for an earlier one).
// request: the id of the confirmation being followed; busy while it runs, so a second click sends nothing.
const wt = { token: 0, key: null, data: null, busy: false, request: null, kind: "terminal", branch: "", dest: "",
             destEdited: false, errors: {}, outcome: null };

/** The same rule as worktrees.suggest_destination in Python: a sibling named after the repository and branch. */
function suggestDestination(source, branch) {
  const slug = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "worktree";
  const cut = source.lastIndexOf("/");
  return source.slice(0, cut) + "/" + source.slice(cut + 1) + "-" + slug;
}

function newRequestId() {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function showWorktree() {
  const key = view.selected;                       // captured first: later selections don't retarget the form
  const token = ++wt.token;
  openSheet("worktree", key);
  setSheetTitle("Create worktree and open session", "Esc: close");
  if (!key) { sheetBody().replaceChildren(el("div", "empty", "Select a session or terminal first: the new worktree starts from its folder.")); return; }
  const data = await api.worktree_preview(key);
  if (token !== wt.token || sheet.mode !== "worktree") return;
  if (data.error) { sheetBody().replaceChildren(el("div", "empty", data.error)); return; }
  const p = data.preview;
  Object.assign(wt, { key, data, busy: false, request: null, kind: data.kind, branch: p.suggestedBranch,
                      dest: p.suggestedDestination, destEdited: false, errors: {}, outcome: null });
  drawWorktree();
  const first = sheetBody().querySelector("input.wt-branch");
  if (first) { first.focus(); first.select(); }
}

/** Esc closes the form; every other key belongs to its fields. A request still running goes on, and its
 *  outcome comes back as a notice. */
export function worktreeKey(e) {
  if (e.key === "Escape") { closeSheet(); return true; }
  return false;
}

function row(label, ...content) {
  const r = el("div", "wt-row");
  r.append(el("span", "wt-label", label));
  const v = el("div", "wt-value");
  v.append(...content);
  r.append(v);
  return r;
}

function input(className, value, onInput) {
  const i = el("input", "agent-input " + className);
  i.value = value;
  i.spellcheck = false;
  i.autocomplete = "off";
  i.disabled = wt.busy || Boolean(wt.outcome);
  i.addEventListener("input", () => onInput(i.value));
  i.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
  });
  return i;
}

function drawWorktree() {
  const d = wt.data, p = d.preview;
  const box = el("div", "wt-form");
  if (d.demo) box.append(el("div", "wt-note", "Demo: the form works, but nothing is created and no window is opened."));

  const from = el("div", "wt-source");
  from.append(el("span", "tl-provider p-" + d.kind, d.kinds.find(([k]) => k === d.kind)?.[1] || d.kind),
              el("span", "wt-name", d.name), el("span", "wt-path", p.source));
  box.append(row("From", from));
  const base = el("div", "wt-base");
  base.append(el("code", "wt-hash", p.short), el("span", "wt-subject", p.subject || ""),
              el("span", "muted", p.detached ? "detached HEAD" : "on " + p.branch));
  box.append(row("Starts at", base));

  const branch = input("wt-branch", wt.branch, (v) => {
    wt.branch = v;
    if (!wt.destEdited) { wt.dest = suggestDestination(p.source, v.trim()); dest.value = wt.dest; }
  });
  box.append(row("New branch", branch, fieldError("branch")));
  const dest = input("wt-dest", wt.dest, (v) => { wt.dest = v; wt.destEdited = true; });
  box.append(row("Folder", dest, el("div", "wt-help", "A new folder next to the checkout. It must not exist yet."),
                 fieldError("destination")));

  const kinds = el("div", "segmented");
  kinds.setAttribute("role", "radiogroup");
  for (const [k, label] of d.kinds) {
    const b = button(label, () => { wt.kind = k; drawWorktree(); }, wt.kind === k ? "active" : "");
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(wt.kind === k));
    b.disabled = wt.busy || Boolean(wt.outcome);
    kinds.append(b);
  }
  box.append(row("Open in", kinds));
  box.append(el("div", "wt-help wt-keep", "The checkout you start from keeps its branch and uncommitted changes."));

  if (wt.errors.form) box.append(el("div", "wt-error", wt.errors.form));
  if (wt.outcome) box.append(outcomeView());
  else {
    const actions = el("div", "agent-actions");
    const go = button(wt.busy ? "Creating…" : "Create and open", () => submit(), "primary");
    go.disabled = wt.busy;
    actions.append(go, button("Cancel", () => closeSheet()));
    box.append(actions);
  }
  sheetBody().replaceChildren(box);
}

function fieldError(name) {
  return wt.errors[name] ? el("div", "wt-error", wt.errors[name]) : el("span");
}

async function submit() {
  if (wt.busy || wt.outcome || !wt.data) return;
  const token = wt.token, key = wt.key, p = wt.data.preview;
  const request = newRequestId();
  const sent = { branch: wt.branch.trim(), dest: wt.dest.trim(), kind: wt.kind };
  wt.busy = true;
  wt.request = request;
  wt.errors = {};
  drawWorktree();
  const r = await api.worktree_create(key, request, p.source, p.base, sent.branch, sent.dest, sent.kind);
  if (r.error) { finish(token, { error: r.error }); return; }
  follow(token, request);
}

/** Polls a request until it is done, then shows it in the form, or as a notice if the form was closed. */
async function follow(token, request) {
  let job;
  for (;;) {
    await sleep(POLL_MS);
    job = await api.worktree_result(request);
    if (job.error || job.state === "done") break;
  }
  finish(token, job);
}

function finish(token, job) {
  const here = token === wt.token && sheet.mode === "worktree";
  if (job.error) {
    if (here) { wt.busy = false; wt.errors = { form: job.error }; drawWorktree(); }
    else notify(job.error, "warning", 6);
    return;
  }
  const result = job.result, launch = job.launch;
  if (result.status === "rejected") {
    if (here) { wt.busy = false; wt.errors = { ...(result.errors || {}) }; if (!result.errors) wt.errors.form = result.message; drawWorktree(); }
    else notify(result.message, "warning", 8);
    return;
  }
  if (result.status === "created" && launch && launch.ok) {
    const what = (wt.data && wt.data.kinds.find(([k]) => k === job.kind)?.[1]) || "A session";
    notify(result.simulated ? result.message : `Worktree created at ${result.path}. ${what} opened there.`, "information", 6);
    if (here) closeSheet();
    return;
  }
  if (here) { wt.busy = false; wt.outcome = job; drawWorktree(); }
  else notify(result.status === "created" ? `Worktree created at ${result.path}, but its session didn't open: ${launch && launch.error}`
                                          : result.message, "warning", 12);
}

function outcomeView() {
  const job = wt.outcome, result = job.result;
  const box = el("div", "wt-outcome " + (result.status === "created" ? "created" : "uncertain"));
  if (result.status === "created") {
    box.append(el("h3", "", "Worktree created"), el("div", "wt-path", result.path),
               el("div", "", "Its session didn't open: " + ((job.launch && job.launch.error) || "no reason was given.")));
    const actions = el("div", "agent-actions");
    const again = button("Open that folder again", async () => {
      if (wt.busy) return;
      const token = wt.token, request = job.request;
      wt.busy = true;
      again.disabled = true;
      const r = await api.worktree_open(request);
      if (r.error) { wt.busy = false; again.disabled = false; notify(r.error, "warning", 6); return; }
      wt.outcome = null;
      follow(token, request);
    }, "primary");
    actions.append(again, button("Close", () => closeSheet()));
    box.append(actions);
  } else {
    box.append(el("h3", "", "Not sure what was created"), el("div", "", result.message));
    const actions = el("div", "agent-actions");
    actions.append(button("Close", () => closeSheet()));
    box.append(actions);
  }
  return box;
}
