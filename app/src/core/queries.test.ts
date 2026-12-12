import { describe, expect, it } from "vitest";
import type { Dashboard } from "./dashboard";
import { answer } from "./queries";

const dashboard = { sessions: [] } as unknown as Dashboard;

describe("queries", () => {
  it("answers a known query, and says when a session isn't there", async () => {
    expect(await answer("replies", { sid: "nope" }, { dashboard, now: 0 })).toEqual({ ok: true, result: null });
  });

  it("refuses a kind it doesn't know", async () => {
    expect(await answer("nothing" as never, {} as never, { dashboard, now: 0 })).toEqual({ ok: false, error: "Unknown query nothing." });
  });
});
