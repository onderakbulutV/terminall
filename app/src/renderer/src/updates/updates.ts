import { create } from "zustand";
import { releasePage, type UpdateState } from "@shared/updates";
import { askToChoose, askToConfirm } from "../dialogs/confirm";
import { inform, succeed, warn } from "../feedback/feedback";
import { downloadQuestion, restartQuestion, UP_TO_DATE } from "./updateWords";

/** What is known of a newer terminALL (null until the main process has said). */
export const useUpdate = create<{ state: UpdateState | null }>()(() => ({ state: null }));

export function watchUpdates(): () => void {
  const set = (state: UpdateState | null) => useUpdate.setState({ state });
  void window.terminall.updates.state().then(set);
  return window.terminall.updates.onState(set);
}

/** Looks for a newer version now: what there is to say of it, "" when one was found. */
export async function lookForUpdate(): Promise<{ text: string; failed: boolean }> {
  const problem = await window.terminall.updates.check();
  const state = await window.terminall.updates.state();
  useUpdate.setState({ state });
  return { text: problem || (state.phase === "idle" ? UP_TO_DATE : ""), failed: Boolean(problem) };
}

/** The app menu's check: it always says what it found. */
export async function checkForUpdate(): Promise<void> {
  const { text, failed } = await lookForUpdate();
  if (failed) warn(text);
  else if (text) succeed(text);
  else await goOnWithUpdate();
}

/** The next step of an update, after you agree to it: the download, or the restart. */
export async function goOnWithUpdate(): Promise<void> {
  const { state } = useUpdate.getState();
  if (state?.phase === "ready") {
    if (await askToConfirm(restartQuestion(state))) window.terminall.updates.restart();
    return;
  }
  if (state?.phase !== "available") return;
  if (state.byHand) {
    if (await askToConfirm({ title: `terminALL ${state.version} is available`, confirm: "Open its page",
      body: "This copy can't be replaced where it is. Download the new one, and drag it to Applications." })) window.open(releasePage(state.version));
    return;
  }
  const choice = await askToChoose(downloadQuestion(state));
  if (choice === "other") window.open(releasePage(state.version));
  if (choice !== "confirm") return;
  const problem = await window.terminall.updates.download();
  if (problem) warn(problem);
  else inform(`terminALL ${state.version} is ready`, "Restart from the status bar, or it is installed when you quit.");
}
