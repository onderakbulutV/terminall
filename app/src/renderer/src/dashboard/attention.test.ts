import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import { attentionLabel, attentionNotice, attentionTitle, selectionAfterFilter, shownSessions } from "./attention";

const row = (sid: string, attention = false) => ({ sid, name: sid, attention }) as SessionRow;
const rows = [row("api-refactor"), row("docs-site", true), row("mobile-app")];

describe("the Needs attention filter", () => {
  it("shows every row while it is off", () => {
    expect(shownSessions(rows, false, 1, null)).toEqual({ rows, title: "Sessions", empty: "" });
  });

  it("keeps the rows waiting for an answer or possibly stuck, and a send waiting for its second Enter", () => {
    const only = shownSessions(rows, true, 1, null);
    expect(only.rows.map((r) => r.sid)).toEqual(["docs-site"]);
    expect(only.title).toBe("Sessions · needs attention: 1  (n: show all)");
    expect(only.empty).toBe("");
    const kept = shownSessions(rows, true, 1, "mobile-app");
    expect(kept.rows.map((r) => r.sid)).toEqual(["docs-site", "mobile-app"]);
  });

  it("says so when nothing needs attention", () => {
    const none = shownSessions([row("api-refactor")], true, 0, null);
    expect(none.rows).toEqual([]);
    expect(none.empty.startsWith("Nothing needs your attention")).toBe(true);
  });

  it("selects the first row it shows once the selected one is hidden", () => {
    const shown = shownSessions(rows, true, 1, null).rows;
    expect(selectionAfterFilter(shown, "api-refactor")).toBe("docs-site");
    expect(selectionAfterFilter(shown, "docs-site")).toBeUndefined();
    expect(selectionAfterFilter([], "api-refactor")).toBeNull();
  });

  it("words its button, toast and palette item as the Python window did", () => {
    expect(attentionTitle(false, 1)).toBe("1 row needs you — show only those (n)");
    expect(attentionTitle(false, 2)).toBe("2 rows need you — show only those (n)");
    expect(attentionTitle(true, 2)).toBe("Showing only the rows that need you — show all (n)");
    expect(attentionNotice(true)).toContain("waiting for an answer or possibly stuck");
    expect(attentionNotice(false)).toBe("Showing every row");
    expect(attentionLabel(false)).toBe("Needs attention: only the rows that need you");
    expect(attentionLabel(true)).toBe("Needs attention: show every row");
  });
});
