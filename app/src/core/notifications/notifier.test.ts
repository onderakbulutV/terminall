import { describe, expect, it } from "vitest";
import { RAW_BUSY, RAW_IDLE, RAW_WAITING, Session } from "../claude/session";
import { DEFAULT_SETTINGS, type CoreSettings } from "../settings";
import { Notifier, type PostNotification } from "./notifier";

const now = 1_800_000_000;

/** A live session with no transcript; `quietSince` is when it last showed a sign of life. */
function session(status: string, quietSince = now, settings: CoreSettings = DEFAULT_SETTINGS): Session {
  return new Session({ sid: "s1", name: "demo", cwd: "/tmp", live: true, status, pid: 1, tty: "ttys001", started: 0,
    statusSince: quietSince, main: null, agents: [] }, settings);
}

const quiet: PostNotification = () => {};

describe("Notifier", () => {
  it("sends nothing for the state found at start", () => {
    expect(new Notifier(quiet).check([session(RAW_WAITING)], now, DEFAULT_SETTINGS)).toEqual([]);
  });

  it("announces a question and a finish", () => {
    const n = new Notifier(quiet);
    const settings = { ...DEFAULT_SETTINGS, notifyMinWork: 20 };
    n.check([session(RAW_IDLE)], now, settings);
    expect(n.check([session(RAW_BUSY)], now, settings)).toEqual([]);                    // starting work is silent
    expect(n.check([session(RAW_WAITING)], now + 5, settings).map((x) => x.title)).toEqual(["demo needs your answer"]);
    n.check([session(RAW_BUSY)], now + 10, settings);
    expect(n.check([session(RAW_IDLE)], now + 15, settings)).toEqual([]);               // a 5 s turn is too short
    n.check([session(RAW_BUSY)], now + 20, settings);
    const done = n.check([session(RAW_IDLE)], now + 80, settings);
    expect(done.map((x) => x.title)).toEqual(["demo finished"]);
    expect(done[0].message).toContain("1m 0s");
  });

  it("announces stuck once per working stretch", () => {
    const settings = { ...DEFAULT_SETTINGS, stuckMinutes: 10 };
    const n = new Notifier(quiet);
    n.check([session(RAW_IDLE, now, settings)], now, settings);
    const stuck = session(RAW_BUSY, now - 700, settings);
    expect(n.check([stuck], now, settings).map((x) => x.title)).toEqual(["demo may be stuck"]);
    expect(n.check([stuck], now + 1, settings)).toEqual([]);
  });

  it("is turned off by its switches", () => {
    const n = new Notifier(quiet);
    n.check([session(RAW_IDLE)], now, DEFAULT_SETTINGS);
    expect(n.check([session(RAW_WAITING)], now, { ...DEFAULT_SETTINGS, notifyInput: false })).toEqual([]);
    n.check([session(RAW_IDLE)], now, DEFAULT_SETTINGS);
    expect(n.check([session(RAW_WAITING)], now, { ...DEFAULT_SETTINGS, notify: false })).toEqual([]);
  });

  it("posts through the injected function, a few at a time", () => {
    const posted: { title: string; message: string; sound: string; group: string }[] = [];
    const n = new Notifier((p) => posted.push(p));
    n.check([session(RAW_IDLE)], now, DEFAULT_SETTINGS);
    n.send(n.check([session(RAW_WAITING)], now, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
    expect(posted).toEqual([{ title: "terminALL · demo needs your answer", message: "waiting for your answer", sound: "Glass",
      tty: "ttys001", group: "terminall.s1" }]);
    const many = Array.from({ length: 5 }, (_, i) => ({ title: `t${i}`, message: "", tty: "", sid: "" }));
    n.send(many, { notifySound: "" });
    expect(posted).toHaveLength(4);
    expect(posted[1].group).toBe("terminall");
  });

  it("forgets sessions that closed", () => {
    const n = new Notifier(quiet);
    n.check([session(RAW_IDLE)], now, DEFAULT_SETTINGS);
    n.check([], now, DEFAULT_SETTINGS);
    expect(n.check([session(RAW_WAITING)], now, DEFAULT_SETTINGS)).toEqual([]);         // seen as new: no notice
  });
});
