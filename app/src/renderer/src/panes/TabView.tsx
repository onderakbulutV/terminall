import { FileTab } from "../files/FileTab";
import { ChatTab } from "../chat/ChatTab";
import { FollowTab } from "../chat/FollowTab";
import { GitTab } from "../git/GitTab";
import { TerminalPane } from "../components/TerminalPane";
import { ViewTab } from "../components/ViewTab";
import { DashboardView } from "../dashboard/DashboardView";
import { SessionTab } from "../session/SessionTab";
import type { Tab } from "../store/tabs";

/** A tab's contents, whatever its kind (a terminal's pane only while `active`: hidden, it keeps its scrollback). */
export function TabView({ tab, active }: { tab: Tab; active: boolean }) {
  switch (tab.kind) {
    case "terminal": return <TerminalPane tab={tab} active={active} />;
    case "overview": return active ? <DashboardView /> : null;
    case "view": return active ? <ViewTab tab={tab} /> : null;
    case "session": return active ? <SessionTab tab={tab} /> : null;
    case "chat": return active ? <ChatTab tab={tab} /> : null;
    case "follow": return active ? <FollowTab tab={tab} /> : null;
    case "git": return active ? <GitTab tab={tab} /> : null;
    case "file": return active ? <FileTab tab={tab} active /> : null;
  }
}
