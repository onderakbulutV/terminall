// The command palette's fuzzy matching (src/terminall/desktop/web/fuzzy.js). Run by tests/test_layout_js.py.
import assert from "node:assert/strict";
import { test } from "node:test";

import { match, rank } from "../../src/terminall/desktop/web/fuzzy.js";

test("characters must appear in order", () => {
  assert.deepEqual(match("aa", "acme-api").positions, [0, 5]);
  assert.equal(match("ipa", "acme-api"), null);
  assert.deepEqual(match("", "anything"), { score: 0, positions: [] });
  assert.ok(match("ACME", "acme-api"));                       // case doesn't matter
  assert.ok(match("acme api", "acme-api"));                   // spaces in the query are ignored
});

test("word starts and runs win", () => {
  const ranked = rank("api", [{ label: "a-cappella-index" }, { label: "acme-api" }, { label: "rapid" }]);
  assert.deepEqual(ranked.map((r) => r.item.label), ["acme-api", "rapid", "a-cappella-index"]);
});

test("the label counts more than the other text", () => {
  const items = [{ label: "docs-site", sub: "terminall" }, { label: "terminall", sub: "codex" }];
  assert.equal(rank("terminall", items)[0].item.label, "terminall");
  assert.deepEqual(rank("codex", items).map((r) => r.item.label), ["terminall"]);   // found by its sub
});

test("no query keeps the order, and the list is capped", () => {
  const items = Array.from({ length: 80 }, (_, i) => ({ label: `row ${i}` }));
  const ranked = rank("", items);
  assert.equal(ranked.length, 50);
  assert.equal(ranked[0].item.label, "row 0");
});

test("hundreds of items rank quickly", () => {
  const items = Array.from({ length: 500 }, (_, i) => ({ label: `session-${i}-refactor-api`, sub: `project-${i % 20} · working` }));
  const start = performance.now();
  for (let n = 0; n < 20; n++) rank("prj7wrk", items);
  assert.ok((performance.now() - start) / 20 < 15, "one ranking took more than 15 ms");
});
