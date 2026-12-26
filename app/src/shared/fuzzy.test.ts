import { describe, expect, it } from "vitest";
import { match, rank } from "./fuzzy";

interface Item { label: string; sub?: string }
const byLabel = (x: Item) => x.label;
const bySub = (x: Item) => [x.sub ?? ""];

describe("fuzzy", () => {
  it("needs the characters in order", () => {
    expect(match("aa", "acme-api")!.positions).toEqual([0, 5]);
    expect(match("ipa", "acme-api")).toBeNull();
    expect(match("", "anything")).toEqual({ score: 0, positions: [] });
    expect(match("ACME", "acme-api")).not.toBeNull();
    expect(match("acme api", "acme-api")).not.toBeNull();
  });

  it("prefers word starts and runs", () => {
    const ranked = rank("api", [{ label: "a-cappella-index" }, { label: "acme-api" }, { label: "rapid" }], byLabel);
    expect(ranked.map((r) => r.item.label)).toEqual(["acme-api", "rapid", "a-cappella-index"]);
  });

  it("counts the label more than the other text", () => {
    const items = [{ label: "docs-site", sub: "terminall" }, { label: "terminall", sub: "codex" }];
    expect(rank("terminall", items, byLabel, bySub)[0].item.label).toBe("terminall");
    expect(rank("codex", items, byLabel, bySub).map((r) => r.item.label)).toEqual(["terminall"]);
  });

  it("finds whole words in the other text, not letters scattered over it", () => {
    const items = [{ label: "Git changes", sub: "uncommitted changes and edited files" }];
    expect(rank("edited files", items, byLabel, bySub)).toHaveLength(1);
    expect(rank("udf", items, byLabel, bySub)).toHaveLength(0);
  });

  it("keeps the order without a query, and caps the list", () => {
    const items = Array.from({ length: 80 }, (_, i) => ({ label: `row ${i}` }));
    const ranked = rank("", items, byLabel);
    expect(ranked).toHaveLength(50);
    expect(ranked[0].item.label).toBe("row 0");
  });

  it("ranks hundreds of items quickly", () => {
    const items = Array.from({ length: 500 }, (_, i) => ({ label: `session-${i}-refactor-api`, sub: `project-${i % 20} · working` }));
    const start = performance.now();
    for (let n = 0; n < 20; n++) rank("prj7wrk", items, byLabel, bySub);
    expect((performance.now() - start) / 20).toBeLessThan(15);
  });
});
