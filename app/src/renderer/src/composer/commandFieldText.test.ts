import { describe, expect, it } from "vitest";
import { commandFieldText } from "./commandFieldText";

describe("the command field's wording", () => {
  it("runs commands, and asks to confirm a waiting /close only on its own row", () => {
    expect(commandFieldText(null, "s-1")).toMatchObject({ action: "Run", note: "" });
    const waiting = { key: "s-1", name: "api" };
    expect(commandFieldText(waiting, "s-1")).toEqual({ action: "Confirm close", note: "Close api? Confirm, or Esc to cancel.",
      placeholder: "■ Close api? Enter on an empty field: confirm · Esc: cancel" });
    expect(commandFieldText(waiting, "s-2")).toMatchObject({ action: "Run",
      note: "A /close waits for api — select that row to confirm it, or Esc to cancel." });
  });
});
