import { beforeEach, describe, expect, it } from "vitest";
import { useTabs } from "./tabs";

const state = () => useTabs.getState();
const ids = () => state().tabs.map((t) => t.id);

describe("tabs", () => {
  beforeEach(() => useTabs.setState({ tabs: [], activeId: null, dashboard: true, opened: 0 }));

  it("shows a new tab at once", () => {
    state().add("a");
    state().add("b");
    expect(ids()).toEqual(["a", "b"]);
    expect(state().activeId).toBe("b");
  });

  it("names a tab when asked, and opens it behind the dashboard in the background", () => {
    state().add("a", "api", true);
    expect(state().tabs[0].name).toBe("api");
    expect(state().dashboard).toBe(true);
    expect(state().activeId).toBe("a");
    state().add("b", "", true);
    expect(state().tabs[1].name).toBe("Terminal 2");
    expect(state().activeId).toBe("a");
  });

  it("shows the neighbour of a closed tab: the next one, else the one before", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().select("b");
    state().remove("b");
    expect(state().activeId).toBe("c");
    state().remove("c");
    expect(state().activeId).toBe("a");
    state().remove("a");
    expect(state().activeId).toBeNull();
  });

  it("keeps the shown tab when another one closes", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().select("a");
    state().remove("c");
    expect(state().activeId).toBe("a");
  });

  it("moves to the next and previous tab, round the ends", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().selectNext(1);
    expect(state().activeId).toBe("a");
    state().selectNext(-1);
    expect(state().activeId).toBe("c");
  });

  it("ignores a tab it doesn't have", () => {
    state().add("a");
    state().select("zzz");
    state().remove("zzz");
    expect(ids()).toEqual(["a"]);
    expect(state().activeId).toBe("a");
  });

  it("keeps each tab's name when another one closes", () => {
    for (const id of ["a", "b", "c"]) state().add(id);
    state().remove("a");
    state().add("d");
    expect(state().tabs.map((t) => t.name)).toEqual(["Terminal 2", "Terminal 3", "Terminal 4"]);
  });

  it("shows the dashboard until a terminal opens, and again when the last one closes", () => {
    expect(state().dashboard).toBe(true);
    state().add("a");
    expect(state().dashboard).toBe(false);
    state().showDashboard();
    expect(state().dashboard).toBe(true);
    state().selectNext(1);                                   // back to the terminal it showed
    expect([state().dashboard, state().activeId]).toEqual([false, "a"]);
    state().remove("a");
    expect(state().dashboard).toBe(true);
  });

  it("takes the title the shell gives", () => {
    state().add("a");
    state().rename("a", "~/projects");
    expect(state().tabs[0].title).toBe("~/projects");
  });
});
