import { describe, expect, it } from "vitest";
import type { ChatState } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import type { Tab } from "../store/tabs";
import { chatItems, fileItems, sessionItems, terminalItems } from "./openItems";

const row = (sid: string, more: Partial<SessionRow>) =>
  ({ sid, name: sid, agent: "claude", project: "acme-api", status: "idle", doing: "", live: true, attention: false, terminal: null, ...more }) as SessionRow;
const chat = (id: string, status: ChatState["status"], text = "") =>
  ({ id, agent: "codex", cwd: "/code/acme-api", status, items: text ? [{ kind: "you", id: "1", text }] : [] }) as unknown as ChatState;

describe("what is open, in the palette", () => {
  it("lists sessions that wait first, open ones after, closed ones only when they match", () => {
    const items = sessionItems([row("asks", { attention: true }), row("quiet", {}), row("gone", { live: false })]);
    expect(items.map((i) => i.section)).toEqual(["Waiting for you", "Open now", undefined]);
  });

  it("names a chat by its first message, and finds ended ones once they match", () => {
    const [open, ended] = chatItems([chat("a", "waiting"), chat("b", "ended", "Export the orders")]);
    expect([open.label, open.section]).toEqual(["Codex · acme-api", "Waiting for you"]);
    expect([ended.label, ended.section]).toEqual(["Export the orders", undefined]);
  });

  it("leaves out tabs that aren't terminals, and terminals that run a session", () => {
    const tabs = [{ id: "overview", kind: "overview", name: "Overview", title: "" }, { id: "t1", kind: "terminal", name: "Terminal 1", title: "" },
      { id: "t2", kind: "terminal", name: "Terminal 2", title: "zsh" }] as Tab[];
    expect(terminalItems(tabs, [row("s", { terminal: "t1" })]).map((i) => i.label)).toEqual(["zsh"]);
  });

  it("says which folder a file is in", () => {
    const [file] = fileItems([{ workspace: "w", root: "/code/acme-api", path: "src/app.py" }]);
    expect([file.label, file.sub]).toEqual(["app.py", "acme-api/src"]);
  });
});
