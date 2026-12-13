// The one way the window tells you something happened: a short title, and one line of detail when there is more.
// Each kind of message has its own call, so its look and how long it stays are decided here, not where it is sent.
import { problemText } from "@shared/problems";
import { showNotice } from "../store/toasts";
import { shapeNotice } from "./notice";

/** Something you may like to know. */
export const inform = (title: string, detail = ""): void => showNotice(shapeNotice("info", title, detail));

/** It worked. */
export const succeed = (title: string, detail = ""): void => showNotice(shapeNotice("success", title, detail));

/** It didn't happen, and you can do something about it ("Choose a project first"). */
export const warn = (title: string, detail = ""): void => showNotice(shapeNotice("warning", title, detail));

/** Something failed: `problem` is an error, a reply's error or a text; `what` says what failed ("Couldn't save"),
 *  and the problem becomes its detail. */
export function fail(problem: unknown, what = ""): void {
  const text = problemText(problem);
  if (what) showNotice(shapeNotice("error", what, text));
  else showNotice(shapeNotice("error", text || "Something went wrong."));
}

/** Errors nothing caught: shown in short (and logged in full) instead of lost. */
export function watchUnexpected(): void {
  const report = (problem: unknown) => {
    const text = problemText(problem);
    if (!text || /ResizeObserver loop/i.test(text)) return;          // the browser's own noise, harmless
    console.error(problem);
    fail(problem, "Something went wrong");
  };
  window.addEventListener("error", (e) => report(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
}

/** A message that comes with its own severity, as the dashboard or a helper's result names it. */
export function tell(severity: "information" | "success" | "warning" | "error", title: string, detail = ""): void {
  const tone = severity === "information" ? "info" : severity;
  showNotice(shapeNotice(tone, title, detail));
}
