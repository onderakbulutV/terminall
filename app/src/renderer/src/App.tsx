import { useEffect } from "react";
import type { AppCommand } from "@shared/commands";
import { TabBar } from "./components/TabBar";
import { TerminalView } from "./components/TerminalView";
import { useTabs } from "./store/tabs";
import { terminals } from "./terminal/sessions";

function runCommand(command: AppCommand): void {
  const { activeId, selectNext } = useTabs.getState();
  if (command === "new-terminal") terminals.open();
  else if (command === "close-terminal" && activeId) terminals.close(activeId);
  else if (command === "next-terminal") selectNext(1);
  else if (command === "previous-terminal") selectNext(-1);
}

export function App() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);

  useEffect(() => window.terminall.commands.onCommand(runCommand), []);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <TabBar />
      <main className="relative min-h-0 flex-1">
        {tabs.map((tab) => (
          <TerminalView key={tab.id} id={tab.id} active={tab.id === activeId} />
        ))}
        {tabs.length === 0 && <EmptyState />}
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="grid h-full place-items-center">
      <div className="text-center">
        <p className="text-sm text-muted">No terminal is open.</p>
        <button
          type="button"
          onClick={() => terminals.open()}
          className="mt-3 cursor-pointer rounded-md border border-border bg-panel px-3 py-1.5 text-xs text-bright hover:border-border-focus"
        >
          New terminal <kbd className="ml-1 text-faint">⌘T</kbd>
        </button>
      </div>
    </div>
  );
}
