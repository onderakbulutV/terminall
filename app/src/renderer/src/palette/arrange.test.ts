import { describe, expect, it } from "vitest";
import { arrange } from "./arrange";
import type { PaletteGroup, PaletteItem, PaletteSection } from "./item";

const item = (group: PaletteGroup, label: string, sub = "", section?: PaletteSection, words?: string): PaletteItem =>
  ({ id: `${group}:${label}`, group, icon: "view", label, sub, section, words, run: () => undefined });
const shape = (query: string, items: PaletteItem[], files?: PaletteItem[]) =>
  arrange(query, items, files).map((b) => [b.title, ...b.rows.map((r) => r.item.label)]);

const items = [
  item("Actions", "New Claude chat", "in acme-api", "Start"),
  item("Actions", "New Claude chat", "in mobile-app"),
  item("Actions", "Source Control", "changes, branches and pull requests", "Go to"),
  item("Sessions", "docs-site", "Claude · waiting", "Waiting for you"),
  item("Chats", "Export the orders", "Claude · acme-api"),
  item("Settings", "Voice", "Dictate", undefined, "microphone language"),
];

describe("the palette's list", () => {
  it("starts with what waits for you, then what to start and where to go", () => {
    expect(shape("", items)).toEqual([["Waiting for you", "docs-site"], ["Start", "New Claude chat"], ["Go to", "Source Control"]]);
  });

  it("groups what matches, the best match's kind first", () => {
    expect(shape("export", items)).toEqual([["Chats", "Export the orders"]]);
    expect(shape("docs", items, [item("Files", "getting-started.md", "docs")])[0]).toEqual(["Sessions", "docs-site"]);
    expect(shape("getting", items, [item("Files", "getting-started.md", "docs")])).toEqual([["Files", "getting-started.md"]]);
  });

  it("finds a start in another workspace, and a settings page by its keywords", () => {
    expect(shape("mobile-app", items)).toEqual([["Actions", "New Claude chat"]]);
    expect(shape("microphone", items)).toEqual([["Settings", "Voice"]]);
  });

  it("leaves out labels that only have the letters scattered over them", () => {
    const labels = [item("Actions", "New Codex chat"), item("Actions", "Compare with another session")];
    expect(shape("chat", labels)).toEqual([["Actions", "New Codex chat"]]);
    expect(shape("ncc", labels)).toEqual([["Actions", "New Codex chat"]]);
  });

  it("says nothing matched with an empty list", () => {
    expect(arrange("zzz", items)).toEqual([]);
  });
});
