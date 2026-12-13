import { create } from "zustand";
import type { PendingCloseView } from "@shared/commandBar";
import type { Staged } from "../composer/staging";

/** Seconds a /close waits for its confirmation (core/commands CLOSE_CONFIRM_TIMEOUT). */
const CLOSE_WAITS = 30;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

export type ComposerMode = "session" | "command";

interface ComposerStore {
  /** Write to session, or Terminall command. */
  mode: ComposerMode;
  /** Each mode's draft (both survive switching). */
  message: string;
  command: string;
  /** Text the Library put in the message field, and the row it was checked for. */
  staged: Staged | null;
  /** A /close waiting for Enter on the empty command field. */
  closeWaiting: PendingCloseView | null;
  /** Counts up each time a field is asked to take the focus. */
  focusRequest: number;
  /** The session whose input box got the last typed text and still waits for the second Enter (null: none), from
   *  the message field or a replies view: an Enter on either's empty field submits it. */
  typedFor: string | null;
  setTypedFor(sid: string | null): void;
  setMode(mode: ComposerMode, focus?: boolean): void;
  setMessage(text: string): void;
  setCommand(text: string): void;
  /** What the main process said waits now (it forgets a /close after a while; so does the field). */
  setCloseWaiting(pending: PendingCloseView | null): void;
  /** Puts Library text in the message field for its row, and shows that field. */
  stage(staged: Staged): void;
}

/** The message field's state, so the Library and the keyboard can reach it. */
export const useComposer = create<ComposerStore>()((set) => ({
  mode: "session",
  message: "",
  command: "",
  staged: null,
  closeWaiting: null,
  focusRequest: 0,
  typedFor: null,
  setTypedFor: (typedFor) => set({ typedFor }),
  setMode: (mode, focus = true) => set((s) => ({ mode, focusRequest: s.focusRequest + (focus ? 1 : 0) })),
  setMessage: (message) => set({ message }),
  setCommand: (command) => set({ command }),
  setCloseWaiting: (closeWaiting) => {
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = closeWaiting ? setTimeout(() => set({ closeWaiting: null }), CLOSE_WAITS * 1000) : null;
    set({ closeWaiting });
  },
  stage: (staged) => set((s) => ({ staged, message: staged.text, mode: "session", focusRequest: s.focusRequest + 1 })),
}));
