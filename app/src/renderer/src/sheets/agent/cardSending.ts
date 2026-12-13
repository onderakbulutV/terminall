// A message typed by hand waits while an approved task card is being typed into the same session, so the two never
// mix in its input box (the Python window's busy_with check).

export const BUSY_NOTE = "An approved task card is being sent to this session — wait for it to finish.";

/** Whether a task card is being typed into session `sid` now (false when that can't be asked). */
export async function cardGoingTo(sid: string): Promise<boolean> {
  try {
    const reply = await window.terminall.queries.query("agentBusy", { sid });
    return reply.ok && reply.result.busy;
  } catch {
    return false;
  }
}
