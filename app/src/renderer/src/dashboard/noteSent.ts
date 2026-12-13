/** Tells the dashboard what was typed into a session or submitted there, for the live feed and the timeline
 *  ("terminALL typed", "terminALL submitted"). */
export function noteSent(sid: string, step: "type" | "submit", text: string): void {
  void window.terminall.queries.query("noteSent", { sid, kind: step === "type" ? "dash" : "enter", text })
    .catch(() => undefined);
}
