import { watchUnsaved } from "./files/fileSessions";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { showAgentNotices } from "./sheets/agent/agentNotices";
import { useDashboard } from "./store/dashboard";
import { useSettings } from "./store/settings";
import { watchWorkspaces } from "./store/workspaces";
import { watchFullScreen } from "./store/layout";
import { watchChats } from "./store/chats";
import { watchUnexpected } from "./feedback/feedback";
import { keepTabs } from "./terminal/keepTabs";
import { welcomeIfNew } from "./welcome/welcome";

window.terminall.dashboard.onState((state) => {
  useDashboard.getState().receive(state);
  showAgentNotices(state.agentNotices);
});
watchWorkspaces();
watchFullScreen();
watchUnexpected();
watchChats();
watchUnsaved();
void keepTabs().finally(() => void welcomeIfNew());
void useSettings.getState().load();
createRoot(document.getElementById("root")!).render(<App />);
