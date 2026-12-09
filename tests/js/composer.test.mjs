// The desktop composers' rules (src/terminall/desktop/web/composer.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAFT_PATIENCE, GROW_CAP, clearAfter, counter, draftSettlement, fitHeight, insertText, isSubmitKey, oneAtATime, pickAnswer, projectChoices, promptChoices,
         repliesKey, requestProblem, restoredText, keepNewer, sendFrom, stageFor, stagedProblem, tagMenuItems, tagSaveQueue, tagUses } from "../../src/terminall/desktop/web/composer.js";

test("a composer grows with its text up to its cap, then scrolls inside", () => {
  assert.deepEqual(fitHeight(40), { height: 40, scroll: false });
  assert.deepEqual(fitHeight(GROW_CAP), { height: GROW_CAP, scroll: false });
  assert.deepEqual(fitHeight(900), { height: GROW_CAP, scroll: true });
  assert.deepEqual(fitHeight(150, 100), { height: 100, scroll: true });
});

test("the counter and the limit use the request as it will be sent (trimmed)", () => {
  assert.deepEqual(counter("  hello  ", 4000), { text: "5 / 4,000", over: false });
  assert.deepEqual(counter("x".repeat(4001), 4000), { text: "4,001 / 4,000", over: true });
  assert.equal(requestProblem("   ", 10), "Write a request first");
  assert.match(requestProblem("x".repeat(11), 10), /11 characters; the limit is 10/);
  assert.equal(requestProblem(" two\nlines ", 10), "");
});

test("only ⌘Enter outside an input method's composition submits", () => {
  assert.ok(isSubmitKey({ metaKey: true, key: "Enter" }));
  assert.ok(!isSubmitKey({ metaKey: false, key: "Enter" }));                       // Enter: a new line
  assert.ok(!isSubmitKey({ metaKey: true, key: "Enter", isComposing: true }));
  assert.ok(!isSubmitKey({ metaKey: true, key: "Enter", keyCode: 229 }));
});

test("a second submission while the first is on its way does nothing", async () => {
  let calls = 0, release;
  const send = oneAtATime(() => { calls += 1; return new Promise((r) => { release = r; }); });
  const first = send("a");
  assert.equal(send.busy(), true);
  assert.equal(await send("b"), null);
  release("done");
  assert.equal(await first, "done");
  assert.equal(calls, 1);
  assert.equal(send.busy(), false);
  const failing = oneAtATime(async () => { throw new Error("no"); });
  await assert.rejects(failing());
  assert.equal(failing.busy(), false);                                              // a failure frees it too
});

test("the field is emptied after drafting only if it still holds what was sent", () => {
  assert.ok(clearAfter("fix it", " fix it "));
  assert.ok(!clearAfter("fix it", "fix it, and also the docs"));
});

test("two repositories with one name are told apart by their folder", () => {
  const choices = projectChoices([{ name: "api", root: "/a/api", path: "~/a/api" }, { name: "api", root: "/b/api", path: "~/b/api" },
                                  { name: "docs", root: "/c/docs", path: "~/c/docs" }]);
  assert.deepEqual(choices.map((c) => c.reference), ["api (~/a/api)", "api (~/b/api)", "docs"]);
  assert.deepEqual(choices.map((c) => c.duplicate), [true, true, false]);
  assert.match(choices[0].sub, /^~\/a\/api · same name/);
  assert.deepEqual(projectChoices(undefined), []);
});

test("a reference goes in at the cursor with spaces only where they are missing", () => {
  assert.deepEqual(insertText("", 0, 0, "api"), { value: "api ", cursor: 4 });
  assert.deepEqual(insertText("In fix it", 3, 3, "api"), { value: "In api fix it", cursor: 7 });
  assert.deepEqual(insertText("Inapi", 2, 2, "docs"), { value: "In docs api", cursor: 8 });
  assert.deepEqual(insertText("Fix the bug in .", 15, 15, "api"), { value: "Fix the bug in api.", cursor: 18 });
  assert.deepEqual(insertText("replace OLD here", 8, 11, "api"), { value: "replace api here", cursor: 11 });
});

test("only the entries that fit the selected row are offered", () => {
  const entries = [{ name: "Review", kind: "prompt", params: [], description: "look" },
                   { name: "Tests", kind: "command", params: [{ name: "path", default: "" }] },
                   { name: "Flow", kind: "chain", params: [] }];
  assert.deepEqual(promptChoices(entries, "session").map((e) => e.name), ["Review"]);
  assert.deepEqual(promptChoices(entries, "terminal").map((e) => e.name), ["Tests"]);
  assert.deepEqual(promptChoices(entries, undefined).map((e) => e.name), ["Review", "Tests"]);
  assert.equal(promptChoices(entries, "terminal")[0].sub, "command · asks for path");
});

test("a request being drafted settles only on its own outcome, and is emptied only if it worked", () => {
  const sent = { id: "a1", text: "fix it", since: 0 };
  // another request's outcome, or none yet: wait
  assert.equal(draftSettlement(sent, { drafting: false, drafted: { b2: { ok: true, error: "" } } }, "fix it", 1000), "wait");
  assert.equal(draftSettlement({ ...sent, id: null }, { drafting: false, drafted: {} }, "fix it", DRAFT_PATIENCE * 2), "wait");
  // it worked: emptied, unless something else was typed meanwhile
  assert.equal(draftSettlement(sent, { drafted: { a1: { ok: true, error: "" } } }, "fix it", 1000), "clear");
  assert.equal(draftSettlement(sent, { drafted: { a1: { ok: true, error: "" } } }, "fix it, and the docs", 1000), "keep");
  // it failed (an unexpected error looks like an empty request otherwise): the request stays
  assert.equal(draftSettlement(sent, { drafting: false, drafted: { a1: { ok: false, error: "RuntimeError" } } }, "fix it", 1000), "keep");
  // drafting stopped and no outcome ever came: let go after a while, keeping the text
  assert.equal(draftSettlement(sent, { drafting: true, drafted: {} }, "fix it", DRAFT_PATIENCE * 2), "wait");
  assert.equal(draftSettlement(sent, { drafting: false, drafted: {} }, "fix it", DRAFT_PATIENCE - 1), "wait");
  assert.equal(draftSettlement(sent, { drafting: false }, "fix it", DRAFT_PATIENCE + 1), "keep");
});

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test("a saved prompt stays bound to the row it was staged for, though another row was selected meanwhile", async () => {
  const view = { selected: "A" };
  const asked = [];
  const reply = deferred();
  const staging = stageFor(view.selected, (key) => { asked.push(key); return reply.promise; });
  view.selected = "B";                                  // selected before the library's check came back
  reply.resolve({ text: "run the tests", target: "api-refactor" });
  const r = await staging;
  assert.deepEqual(asked, ["A"]);
  assert.equal(r.key, "A");
  assert.match(stagedProblem(r, "run the tests", view.selected), /prepared for api-refactor/);   // not sent to B
  assert.equal(stagedProblem(r, "run the tests", "A"), "");
  assert.equal(stagedProblem(r, "run the tests, then lint", "B"), "");           // changed by hand: the user's own
  assert.deepEqual(await stageFor("A", async () => ({ error: "No such entry" })), { error: "No such entry" });
});

test("a message sent keeps a new draft typed while it was on its way", async () => {
  const field = { value: "first message" };
  const reply = deferred();
  const sent = [];
  const sending = sendFrom(field, "A", (key, text) => { sent.push([key, text]); return reply.promise; });
  field.value = "second draft";                          // typed before the answer came
  reply.resolve({ clear: true });
  await sending;
  assert.deepEqual(sent, [["A", "first message"]]);
  assert.equal(field.value, "second draft");

  const same = { value: "hello" };
  await sendFrom(same, "A", async () => ({ clear: true }));
  assert.equal(same.value, "");
  const kept = { value: "hello" };
  await sendFrom(kept, "A", async () => ({ clear: false }));
  assert.equal(kept.value, "hello");
});

test("in the replies view, typing a reply never closes or scrolls the view; the history keeps its keys", () => {
  const key = (k, more = {}) => ({ key: k, ...more });
  // in the composer: y, Enter and the arrows are the field's
  for (const k of ["y", "Y", "Enter", "ArrowUp", "ArrowDown", "PageDown", " ", "n"]) assert.equal(repliesKey(key(k), true), "pass");
  assert.equal(repliesKey(key("Escape"), true), "close");
  assert.equal(repliesKey(key("Tab"), true), "tab");
  // in the history: y closes as before, arrows and pages scroll
  assert.equal(repliesKey(key("y"), false), "close");
  assert.equal(repliesKey(key("Escape"), false), "close");
  for (const k of ["ArrowDown", "PageUp", "Home", "Enter"]) assert.equal(repliesKey(key(k), false), "pass");
  // an input method composing keeps every key, Escape too
  assert.equal(repliesKey(key("Escape", { isComposing: true }), true), "pass");
  assert.equal(repliesKey(key("y", { keyCode: 229 }), false), "pass");
});

test("a reply that couldn't be sent comes back with its line breaks, and never over newer text", () => {
  assert.equal(restoredText("first\nsecond", "first second"), "first\nsecond");
  assert.equal(restoredText("first\nsecond", "something else"), "something else");
  assert.equal(restoredText(undefined, "hello"), "hello");
  assert.equal(keepNewer("", "hello"), "hello");
  assert.equal(keepNewer("   ", "hello"), "hello");
  assert.equal(keepNewer("typed meanwhile", "hello"), "typed meanwhile");
  assert.equal(keepNewer(undefined, "hello"), "hello");
});

test("an answer takes two picks of the same choice, and an unpickable choice is never armed", () => {
  const pick = { row: 1, text: "", fingerprint: "f1", available: true };
  const first = pickAnswer({ armed: null, sending: null }, pick);
  assert.equal(first.action, "arm");
  assert.equal(pickAnswer({ armed: first.armed, sending: null }, pick).action, "send");
  assert.equal(pickAnswer({ armed: first.armed, sending: null }, { ...pick, row: 2 }).action, "arm");        // another row
  assert.equal(pickAnswer({ armed: first.armed, sending: null }, { ...pick, fingerprint: "f2" }).action, "arm");  // new question
  assert.equal(pickAnswer({ armed: first.armed, sending: null }, { ...pick, text: "x" }).action, "arm");      // other text
  assert.deepEqual(pickAnswer({ armed: first.armed, sending: null }, { ...pick, available: false }),
                   { action: "unavailable", armed: null });
});

test("nothing is sent again while an answer to the same question is on its way", () => {
  const pick = { row: 1, text: "", fingerprint: "f1", available: true };
  const armed = { row: 1, text: "", fingerprint: "f1" };
  assert.deepEqual(pickAnswer({ armed, sending: "f1" }, pick), { action: "sending", armed: null });
  assert.equal(pickAnswer({ armed, sending: "f0" }, pick).action, "send");   // a reply to an older question
});

test("a tag menu's saves go one at a time, in order, each with the list as it was when it was made", async () => {
  const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
  const replies = [deferred(), deferred()];
  const sent = [];
  const save = tagSaveQueue((ids) => { sent.push(ids); return replies[sent.length - 1].promise; });
  const on = ["t1"];
  const first = save(on);
  on.push("t2");                               // the next click changes the list after the first save started
  const second = save(on);
  await Promise.resolve();
  assert.deepEqual(sent, [["t1"]]);            // the second waits for the first
  replies[0].resolve({ on: ["t1"] });
  assert.deepEqual(await first, { on: ["t1"] });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(sent, [["t1"], ["t1", "t2"]]);
  replies[1].resolve(null);
  assert.deepEqual(await second, { error: "The tags couldn't be saved." });
  const failing = tagSaveQueue(async () => { throw new Error("bridge gone"); });
  assert.deepEqual(await failing(["t1"]), { error: "The tags couldn't be saved." });
  const after = tagSaveQueue(async (ids) => ({ on: ids }));
  assert.deepEqual(await after(["t3"]), { on: ["t3"] });
});

test("the tag menu finds tags by any part of their name and offers to create a new one", () => {
  const tags = [{ id: "t1", name: "release" }, { id: "t2", name: "developer" }];
  assert.deepEqual(tagMenuItems(tags, "").map((i) => i.tag.name), ["release", "developer"]);
  assert.deepEqual(tagMenuItems(tags, "LEA"), [{ kind: "tag", tag: tags[0] }, { kind: "create", name: "LEA" }]);
  assert.deepEqual(tagMenuItems(tags, "  Release "), [{ kind: "tag", tag: tags[0] }]);   // already a tag, any case
  assert.deepEqual(tagMenuItems([], "  code   reviewer "), [{ kind: "create", name: "code reviewer" }]);
  assert.equal(tagMenuItems([], "x".repeat(40))[0].name.length, 32);
});

test("a tag's use is said in words", () => {
  assert.equal(tagUses(0), "not on any session");
  assert.equal(tagUses(1), "on 1 session");
  assert.equal(tagUses(3), "on 3 sessions");
});
