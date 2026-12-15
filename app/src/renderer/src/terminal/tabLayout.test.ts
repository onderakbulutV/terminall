import { describe, expect, it } from "vitest";
import type { SessionRow } from "@shared/dashboard";
import type { Tab } from "../store/tabs";
import { launchOf, savedTabs, type TerminalFacts } from "./tabLayout";

const id = "3f2a9c1e-7b4d-4e8a-9f00-1234567890ab";
const tab = (t: Partial<Tab> & Pick<Tab, "id" | "kind">): Tab => ({ name: t.id, title: "", ...t });
const facts = (rows: Record<string, Partial<SessionRow>>, launches: Record<string, object> = {}, seen: string[] = []): TerminalFacts => ({
  row: (t) => (rows[t] ? ({ live: true, terminal: t, ...rows[t] } as SessionRow) : undefined),
  launch: (t) => launches[t] ?? {},
  seen: (t) => seen.includes(t),
});

describe("the tabs kept for the next start", () => {
  const tabs = [tab({ id: "overview", kind: "overview" }), tab({ id: "t1", kind: "terminal", name: "Claude Code · api", workspace: "w1" }),
    tab({ id: "view:timeline", kind: "view" }), tab({ id: "chat:c1", kind: "chat", chat: "c1" }), tab({ id: "t2", kind: "terminal", name: "Terminal 2" })];

  it("keeps each terminal with the session running in it, by the id it continues by, and the chats, in order", () => {
    const saved = savedTabs({ tabs, activeId: "t1", sideOpen: true, sideView: "chat", sideChat: "c9" },
      facts({ t1: { agent: "claude", cwd: "/code/api", resume: id } }, { t2: { cwd: "/code/web" } }));
    expect(saved).toEqual({
      tabs: [{ kind: "overview" }, { kind: "terminal", name: "Claude Code · api", workspace: "w1", cwd: "/code/api", agent: "claude", resume: id },
        { kind: "chat", chat: "c1" }, { kind: "terminal", name: "Terminal 2", cwd: "/code/web" }],
      active: 1, side: null, sideOpen: true, sideView: "chat", sideChat: "c9",
    });
  });

  it("keeps a session it opened before the session showed up, and drops one you quit", () => {
    const opened = { t1: { cwd: "/code/api", agent: "codex", resume: id } };
    expect(savedTabs({ tabs, activeId: null, sideOpen: false, sideView: "git", sideChat: null }, facts({}, opened)).tabs[1])
      .toEqual({ kind: "terminal", name: "Claude Code · api", workspace: "w1", cwd: "/code/api", agent: "codex", resume: id });
    expect(savedTabs({ tabs, activeId: null, sideOpen: false, sideView: "git", sideChat: null }, facts({}, opened, ["t1"])).tabs[1])
      .toEqual({ kind: "terminal", name: "Claude Code · api", workspace: "w1", cwd: "/code/api" });
  });

  it("opens a kept terminal in its folder, continuing its session", () => {
    expect(launchOf({ kind: "terminal", name: "x", cwd: "/code/api", agent: "claude", resume: id })).toEqual({ cwd: "/code/api", agent: "claude", resume: id });
    expect(launchOf({ kind: "terminal", name: "x" })).toEqual({});
  });
});
