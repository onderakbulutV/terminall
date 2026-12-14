import { describe, expect, it } from "vitest";
import { envelope, NOTE, SUPERVISOR, TERMINALL } from "./protocol";
import { AUTO_ALLOWED } from "./supervisorSystem";
import { shownMessages } from "./supervisorView";

const note = (text: string, at: number) => envelope(NOTE, TERMINALL, SUPERVISOR, 1, { text }, at);

describe("the messages the page gets", () => {
  it("keeps the last ones, not counting what auto mode allowed, with those notes among them", () => {
    const messages = [note("first", 1), note("second", 2), note(`${AUTO_ALLOWED} run a.`, 3), note(`${AUTO_ALLOWED} run b.`, 4), note("third", 5)];
    expect(shownMessages(messages, 2).map((m) => m.body)).toEqual([
      { text: "second" }, { text: `${AUTO_ALLOWED} run a.` }, { text: `${AUTO_ALLOWED} run b.` }, { text: "third" }]);
    expect(shownMessages(messages, 10)).toHaveLength(5);
    expect(shownMessages([], 10)).toEqual([]);
  });
});
