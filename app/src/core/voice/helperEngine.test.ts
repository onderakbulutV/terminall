// The Swift helper's side of voice input, with a fake process: its lines, its commands, and what happens when
// it quits or isn't there. One test starts a real (shell script) process to check the pipes.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { tempDir } from "../testing/fixtures";
import type { VoiceEvent } from "./engine";
import { ManualClock } from "./fakes";
import { HelperEngine, helperPath, spawnHelper, type HelperHandlers } from "./helperEngine";
import { HELPER_MISSING, HELPER_STOPPED } from "./messages";
import { commandLine, readEvent } from "./protocol";
import { Voice } from "./voice";

class FakeHelper {
  sent: string[] = [];
  killed = false;
  constructor(readonly handlers: HelperHandlers) {}
  send(line: string): void {
    this.sent.push(line);
  }
  kill(): void {
    this.killed = true;
  }
  say(record: object): void {
    this.handlers.line(JSON.stringify(record));
  }
}

function engine() {
  const helpers: FakeHelper[] = [];
  const helper = new HelperEngine("/app/terminall-voice", (path, handlers) => {
    expect(path).toBe("/app/terminall-voice");
    const fake = new FakeHelper(handlers);
    helpers.push(fake);
    return fake;
  });
  const events: VoiceEvent[] = [];
  helper.onEvent((event) => events.push(event));
  return { helper, helpers, events };
}

describe("the helper's lines", () => {
  it("reads every event", () => {
    expect(readEvent('{"id":"a","event":"listening"}')).toEqual({ id: "a", kind: "listening" });
    expect(readEvent('{"id":"a","event":"level","level":0.5}')).toEqual({ id: "a", kind: "level", level: 0.5 });
    expect(readEvent('{"id":"a","event":"partial","text":"bir test"}')).toEqual({ id: "a", kind: "partial", text: "bir test" });
    expect(readEvent('{"id":"a","event":"final","text":"bir test ekle"}')).toEqual({ id: "a", kind: "final", text: "bir test ekle" });
    expect(readEvent('{"id":"a","event":"error","message":"No speech"}')).toEqual({ id: "a", kind: "error", message: "No speech" });
    expect(readEvent('{"id":"a","event":"refused","state":"denied","message":"Allow it."}'))
      .toEqual({ id: "a", kind: "refused", state: "denied", message: "Allow it." });
  });

  it("reads anything unexpected as empty, or skips it", () => {
    for (const line of ["", "not json", "[]", "null", '{"event":"listening"}', '{"id":7,"event":"listening"}',
      '{"id":"a","event":"shout"}', '{"id":"a"}']) {
      expect(readEvent(line)).toBeUndefined();
    }
    expect(readEvent('{"id":"a","event":"level","level":"loud"}')).toEqual({ id: "a", kind: "level", level: 0 });
    expect(readEvent('{"id":"a","event":"partial","text":["x"]}')).toEqual({ id: "a", kind: "partial", text: "" });
    expect(readEvent('{"id":"a","event":"refused","state":"done"}'))
      .toEqual({ id: "a", kind: "refused", state: "error", message: "Voice input couldn't start." });
  });

  it("writes one command per line", () => {
    expect(commandLine({ command: "start", id: "a", locale: "tr-TR" })).toBe('{"command":"start","id":"a","locale":"tr-TR"}\n');
    expect(commandLine({ command: "cancel", id: "a" })).toBe('{"command":"cancel","id":"a"}\n');
  });
});

describe("HelperEngine", () => {
  it("starts the helper with the first recording and keeps it for the next", () => {
    const { helper, helpers, events } = engine();
    helper.stop("a");
    helper.cancel("a");
    expect(helpers).toHaveLength(0);                       // nothing to tell a helper that isn't running
    helper.start("a", "en-US");
    helper.stop("a");
    helpers[0].say({ id: "a", event: "final", text: "run the tests" });
    helper.start("b", "tr-TR");
    helper.cancel("b");
    expect(helpers).toHaveLength(1);
    expect(helpers[0].sent).toEqual([
      '{"command":"start","id":"a","locale":"en-US"}\n', '{"command":"stop","id":"a"}\n',
      '{"command":"start","id":"b","locale":"tr-TR"}\n', '{"command":"cancel","id":"b"}\n']);
    expect(events).toEqual([{ id: "a", kind: "final", text: "run the tests" }]);
  });

  it("ends the recording it was working on when the helper quits, and starts a new helper next time", () => {
    const { helper, helpers, events } = engine();
    helper.start("a", "en-US");
    helpers[0].say({ id: "a", event: "listening" });
    helpers[0].handlers.exit(false);
    expect(events.at(-1)).toEqual({ id: "a", kind: "error", message: HELPER_STOPPED });
    helper.start("b", "en-US");
    expect(helpers).toHaveLength(2);
    helpers[1].say({ id: "b", event: "final", text: "" });
    helpers[1].handlers.exit(false);                       // nothing was running: nothing to say
    expect(events).toHaveLength(3);
  });

  it("says voice input isn't installed when the helper is missing", () => {
    const { helper, helpers, events } = engine();
    helper.start("a", "en-US");
    helpers[0].handlers.exit(true);
    expect(events).toEqual([{ id: "a", kind: "refused", state: "unavailable", message: HELPER_MISSING }]);
  });

  it("quits the helper on close, without a message", () => {
    const { helper, helpers, events } = engine();
    helper.start("a", "en-US");
    helper.close();
    expect(helpers[0].killed).toBe(true);
    helpers[0].handlers.exit(false);
    helper.start("b", "en-US");
    expect(events).toEqual([]);
    expect(helpers).toHaveLength(1);
  });

  it("gives Voice a plain message when the helper is missing", () => {
    const { helper, helpers } = engine();
    const voice = new Voice({ engine: helper, clock: new ManualClock() });
    const reply = voice.start("en-US");
    if ("error" in reply) throw new Error(reply.error);
    helpers[0].handlers.exit(true);
    expect(voice.state(reply.id)).toMatchObject({ state: "unavailable", message: HELPER_MISSING });
  });

  it("finds the helper in the app's resources once packaged, else in the build folder", () => {
    expect(helperPath(true, "/Applications/terminALL.app/Contents/Resources", "/x"))
      .toBe("/Applications/terminALL.app/Contents/Resources/terminall-voice");
    expect(helperPath(false, "/r", "/repo/app")).toBe("/repo/app/native/voice/build/terminall-voice");
  });
});

describe("spawnHelper", () => {
  it("reads a real process's lines and notices when it quits", async () => {
    const script = join(tempDir(), "helper.sh");
    writeFileSync(script, '#!/bin/sh\nwhile read line; do echo "{\\"id\\":\\"a\\",\\"event\\":\\"listening\\"}"; done\n');
    chmodSync(script, 0o755);
    const lines: string[] = [];
    const exits: boolean[] = [];
    const child = spawnHelper(script, { line: (text) => lines.push(text), exit: (missing) => exits.push(missing) });
    child.send(commandLine({ command: "start", id: "a", locale: "en-US" }));
    await vi.waitFor(() => expect(lines).toEqual(['{"id":"a","event":"listening"}']));
    child.kill();
    await vi.waitFor(() => expect(exits).toEqual([false]));
    child.send("after it quit\n");                          // dropped, not thrown
  });

  it("says when the helper isn't there", async () => {
    const exits: boolean[] = [];
    spawnHelper(join(tempDir(), "missing"), { line: () => {}, exit: (missing) => exits.push(missing) });
    await vi.waitFor(() => expect(exits).toEqual([true]));
  });
});
