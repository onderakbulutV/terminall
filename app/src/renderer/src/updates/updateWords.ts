// What the window says of an update, by its state (DOM-free).
import type { UpdateState } from "@shared/updates";

export const UP_TO_DATE = "terminALL is up to date";

const megabytes = (bytes: number): string => (bytes > 0 ? `${Math.max(1, Math.round(bytes / 1_000_000))} MB` : "");

/** The status bar's words; "" when there is nothing to do. */
export function barText(s: UpdateState | null): string {
  if (s?.phase === "available") return `Update to ${s.version}`;
  if (s?.phase === "downloading") return `Downloading ${s.version}…`;
  return s?.phase === "ready" ? "Restart to update" : "";
}

/** Settings' line under the version. */
export function settingsText(s: UpdateState): string {
  switch (s.phase) {
    case "off": return "This copy doesn't update itself.";
    case "checking": return "Looking for a newer version…";
    case "available": return `terminALL ${s.version} is available.`;
    case "downloading": return `Downloading terminALL ${s.version}…`;
    case "ready": return `terminALL ${s.version} is ready. It is installed when terminALL restarts or quits.`;
    default: return "";
  }
}

/** The question before the download. */
export const downloadQuestion = (s: UpdateState) => ({
  title: `Update to terminALL ${s.version}?`,
  body: `You have ${s.current}. ${megabytes(s.size) ? `The update is a ${megabytes(s.size)} download from GitHub` : "The update is downloaded from GitHub"}, and you choose when to restart.`,
  confirm: "Download", other: "What's new",
});

/** The question before the restart. */
export const restartQuestion = (s: UpdateState) => ({
  title: `Restart to update to ${s.version}?`,
  body: "Open terminals, chats and working agents stop. Your tabs come back when terminALL opens again. If you'd rather wait, the update is installed when you quit.",
  confirm: "Restart now",
});
