import { describe, expect, it } from "vitest";
import { routeOutput } from "./outputRouter";

describe("terminal output", () => {
  it("is handed to its own terminal through one listener, which stops with the last terminal", () => {
    let listener: ((id: string, data: string) => void) | null = null;
    let listening = 0;
    const api = { onData: (l: (id: string, data: string) => void) => { listener = l; listening += 1; return () => { listener = null; listening -= 1; }; } };
    const a: string[] = [], b: string[] = [];
    const stopA = routeOutput(api, "a", (d) => a.push(d));
    const stopB = routeOutput(api, "b", (d) => b.push(d));
    expect(listening).toBe(1);
    listener!("a", "one");
    listener!("b", "two");
    listener!("c", "nobody's");
    expect([a, b]).toEqual([["one"], ["two"]]);
    stopA();
    listener!("a", "after");
    expect(a).toEqual(["one"]);
    stopB();
    expect(listening).toBe(0);
    const stopAgain = routeOutput(api, "a", (d) => a.push(d));
    expect(listening).toBe(1);
    stopAgain();
  });
});
