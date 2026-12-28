import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPO_URL, type UpdateState } from "@shared/updates";
import { FEED_URL, newerIn, Updates, type UpdateDeps } from "./updates";

const feed = (version: string, url = `${REPO_URL}/releases/download/v${version}/terminALL-${version}-arm64.zip`) =>
  ({ currentRelease: version, releases: [{ version, updateTo: { version, url, size: 1234 } }] });

function setup(more: Partial<UpdateDeps> = {}) {
  const states: UpdateState[] = [], asked: string[] = [], done: string[] = [];
  const updates = new Updates({ current: "2.3.3", on: true, byHand: false, automatic: () => true,
    feed: async (url) => { asked.push(url); return feed("2.4.0"); },
    installer: { download: async () => { done.push("download"); }, restart: () => { done.push("restart"); } },
    changed: (s) => states.push(s), ...more });
  return { updates, states, asked, done };
}

describe("the list of releases", () => {
  it("names a newer version only when it is newer, and downloaded from terminALL's own releases", () => {
    expect(newerIn(feed("2.10.0"), "2.9.9")).toEqual({ version: "2.10.0", size: 1234 });
    for (const same of ["2.3.3", "2.3.2", "1.9.0"]) expect(newerIn(feed(same), "2.3.3")).toBeNull();
    for (const bad of [null, [], {}, feed("9"), feed("2.4.0-beta"), feed("2.4.0", "https://example.com/terminALL.zip"),
      feed("2.4.0", `${REPO_URL}/releases/download/v2.3.0/old.zip`), { currentRelease: "2.4.0", releases: [] }]) expect(newerIn(bad, "2.3.3")).toBeNull();
  });
});

describe("an update", () => {
  it("is found, downloaded only when asked, and installed only when asked", async () => {
    const { updates, states, asked, done } = setup();
    expect(await updates.check()).toBe("");
    expect([asked, updates.now, done]).toEqual([[FEED_URL], { phase: "available", current: "2.3.3", version: "2.4.0", size: 1234, byHand: false }, []]);
    updates.restart();
    expect(done).toEqual([]);
    expect(await updates.download()).toBe("");
    expect([states.map((s) => s.phase), done]).toEqual([["checking", "available", "downloading", "ready"], ["download"]]);
    expect(await updates.check()).toBe("");                  // a version that is ready stays
    updates.restart();
    expect([updates.now.phase, done]).toEqual(["ready", ["download", "restart"]]);
  });

  it("stays offered when its download fails, and a check that fails changes nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let online = true;
    const { updates } = setup({ feed: async () => { if (!online) throw new Error("offline"); return feed("2.4.0"); },
      installer: { download: async () => { throw new Error("not signed by the same developer"); }, restart: () => undefined } });
    await updates.check();
    expect(await updates.download()).toContain("couldn't be downloaded or checked");
    online = false;
    expect(await updates.check()).toContain("Couldn't reach GitHub");
    expect([updates.now.phase, updates.now.version]).toEqual(["available", "2.4.0"]);
  });

  it("is only pointed at when this copy can't be replaced, and never looked for in development or the demo", async () => {
    const fixed = setup({ byHand: true });
    await fixed.updates.check();
    await fixed.updates.download();
    expect([fixed.updates.now.phase, fixed.done]).toEqual(["available", []]);
    const off = setup({ on: false });
    expect([await off.updates.check(), off.asked, off.updates.now.phase]).toEqual(["This copy doesn't update itself.", [], "off"]);
  });
});

describe("looking by itself", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("happens soon after the start and once a day, and not at all when turned off", async () => {
    let on = true;
    const { updates, asked } = setup({ automatic: () => on, feed: async (url) => { asked.push(url); return null; } });
    updates.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(23 * 3600_000);
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    expect(asked).toHaveLength(2);
    on = false;
    await vi.advanceTimersByTimeAsync(72 * 3600_000);
    expect(asked).toHaveLength(2);
    updates.stop();
  });
});
