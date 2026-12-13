// macOS notifications when a session needs you. The dashboard's thread decides (core/notifications/notifier.ts),
// the main process posts them, and a click shows the session in the window.

/** One notification as the dashboard's thread hands it to the main process. */
export interface SessionNotice {
  title: string;
  message: string;
  /** A sound from /System/Library/Sounds; "" for silent. */
  sound: string;
  tty: string;
  /** One group per session ("terminall.<sid>"): a newer notification replaces the older. */
  group: string;
}

/** The session a clicked notification was about. */
export interface NoticeTarget {
  sid: string;
  tty: string;
}

/** The session id in a notification's group ("terminall.<sid>"), or "" when it has none. */
export const sidOfGroup = (group: string): string => (group.startsWith("terminall.") ? group.slice("terminall.".length) : "");

export const NotificationChannel = { showSession: "notifications:show-session" } as const;

export interface NotificationApi {
  /** A notification was clicked: show its session. Returns a function that stops listening. */
  onShowSession(listener: (target: NoticeTarget) => void): () => void;
}
