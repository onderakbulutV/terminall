import { describe, expect, it } from "vitest";
import type { UpdateState } from "@shared/updates";
import { barText, downloadQuestion, restartQuestion, settingsText } from "./updateWords";

const state = (more: Partial<UpdateState>): UpdateState => ({ phase: "idle", current: "2.3.3", version: "2.4.0", size: 131_400_000, byHand: false, ...more });

describe("an update in words", () => {
  it("shows in the status bar only when there is something to do or wait for", () => {
    expect((["off", "idle", "checking", "available", "downloading", "ready"] as const).map((phase) => barText(state({ phase }))))
      .toEqual(["", "", "", "Update to 2.4.0", "Downloading 2.4.0…", "Restart to update"]);
    expect(barText(null)).toBe("");
  });

  it("says how much is downloaded before it is, and what a restart stops", () => {
    expect(downloadQuestion(state({})).body).toBe("You have 2.3.3. The update is a 131 MB download from GitHub, and you choose when to restart.");
    expect(downloadQuestion(state({ size: 0 })).body).toContain("The update is downloaded from GitHub,");
    expect(restartQuestion(state({})).body).toContain("working agents stop");
    expect(settingsText(state({ phase: "available" }))).toBe("terminALL 2.4.0 is available.");
  });
});
