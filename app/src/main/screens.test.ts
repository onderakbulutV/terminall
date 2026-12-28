import { describe, expect, it } from "vitest";
import { STATUS_REPLY } from "../core/programStatus";
import { Screens } from "./screens";

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("the copy of each terminal", () => {
  it("answers a program that asks, and knows what each says of itself, however its output is cut", async () => {
    const screens = new Screens(), sent: string[] = [];
    screens.open("a", { cols: 40, rows: 5 }, (data) => sent.push(data));
    screens.open("b", { cols: 40, rows: 5 }, (data) => sent.push(data));
    screens.write("a", "hello\x1b]7501;?\x1b\\");
    screens.write("a", "\x1b]7501;state=blo");
    screens.write("a", "cked:kind=permission:app=grok\x07 there");
    await settle();
    expect(sent).toEqual([STATUS_REPLY]);
    expect(screens.programs()).toEqual({ a: { state: "blocked", kind: "permission", app: "grok", message: "" } });
    expect(screens.texts().a).toBe("hello there");
    screens.write("a", "\x1b]133;A\x07");                         // back at the shell's prompt
    await settle();
    expect(screens.programs()).toEqual({});
    screens.close("a");
    screens.close("b");
  });
});
