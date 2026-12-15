import type { Tab } from "../store/tabs";
import { TerminalView } from "./TerminalView";

export function TerminalPane({ tab, active }: { tab: Tab; active: boolean }) {
  return (
    <div hidden={!active} className="absolute inset-0 bg-bg">
      <TerminalView id={tab.id} active={active} />
    </div>
  );
}
