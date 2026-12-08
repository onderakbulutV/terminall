// The desktop composers' rules (src/terminall/desktop/web/composer.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { GROW_CAP, clearAfter, counter, fitHeight, isSubmitKey, oneAtATime, requestProblem } from "../../src/terminall/desktop/web/composer.js";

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
