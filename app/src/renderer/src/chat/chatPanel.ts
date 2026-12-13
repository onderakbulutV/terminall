// The terminal beside a chat: a shell in the chat's folder, shown in a panel on the right of its tab. Hiding the
// panel keeps the shell; it ends with the chat's tab, or by itself (exit).
import { create } from "zustand";
import { terminals } from "../terminal/sessions";

const KEY = "terminall.chatPanelWidth";
export const PANEL_MIN = 280;
const DEFAULT = 440;

interface ChatPanels {
  /** Each chat's terminal (by chat id) and whether its panel is shown. */
  panels: Record<string, { terminal: string; shown: boolean }>;
  /** The panel's width in px, the same for every chat, kept between launches. */
  width: number;
  /** Shows the chat's terminal, opening it in `cwd` the first time, or hides it. */
  toggle(chat: string, cwd: string): void;
  /** Ends the chat's terminal (its tab closed, or it was removed). */
  end(chat: string): void;
  setWidth(width: number): void;
}

const savedWidth = (): number => {
  const n = Number(localStorage.getItem(KEY));
  return Number.isFinite(n) && n >= PANEL_MIN ? n : DEFAULT;
};

export const useChatPanels = create<ChatPanels>()((set, get) => {
  const drop = (chat: string) => set((s) => {
    const { [chat]: _, ...panels } = s.panels;
    return { panels };
  });
  return {
    panels: {},
    width: savedWidth(),
    toggle: (chat, cwd) => {
      const panel = get().panels[chat];
      if (panel) { set((s) => ({ panels: { ...s.panels, [chat]: { ...panel, shown: !panel.shown } } })); return; }
      const terminal = terminals.openBeside({ cwd }, () => drop(chat));
      set((s) => ({ panels: { ...s.panels, [chat]: { terminal, shown: true } } }));
    },
    end: (chat) => {
      const panel = get().panels[chat];
      if (panel) terminals.close(panel.terminal);              // its ending drops the panel
    },
    setWidth: (width) => {
      set({ width });
      localStorage.setItem(KEY, String(Math.round(width)));
    },
  };
});
