import { useComposer } from "../store/composer";
import { showNotices } from "./notices";

/** Esc on the dashboard or in the command field: drops a waiting /close, and says so. */
export async function cancelClose(): Promise<void> {
  if (!useComposer.getState().closeWaiting) return;
  useComposer.getState().setCloseWaiting(null);
  const said = await window.terminall.commandBar.cancel();
  if (said) showNotices([said]);
}
