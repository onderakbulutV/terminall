import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useDashboard } from "./store/dashboard";
import { useSettings } from "./store/settings";

window.terminall.dashboard.onState((state) => useDashboard.getState().receive(state));
void useSettings.getState().load();
createRoot(document.getElementById("root")!).render(<App />);
