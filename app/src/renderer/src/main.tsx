import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { showAgentNotices } from "./sheets/agent/agentNotices";
import { registerChainLaunch } from "./sheets/agent/chainLaunch";
import { useDashboard } from "./store/dashboard";
import { useSettings } from "./store/settings";
import { watchWorkspaces } from "./store/workspaces";
import { watchFullScreen } from "./store/layout";
import { watchChats } from "./store/chats";

window.terminall.dashboard.onState((state) => {
  useDashboard.getState().receive(state);
  showAgentNotices(state.agentNotices);
});
registerChainLaunch();
watchWorkspaces();
watchFullScreen();
watchChats();
void useSettings.getState().load();
createRoot(document.getElementById("root")!).render(<App />);
