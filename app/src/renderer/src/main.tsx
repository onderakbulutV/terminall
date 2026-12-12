import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { terminals } from "./terminal/sessions";

terminals.open(); // the window opens with one terminal
createRoot(document.getElementById("root")!).render(<App />);
