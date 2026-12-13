import { Notification } from "electron";
import { sidOfGroup, type NoticeTarget, type SessionNotice } from "@shared/notifications";

/** Posts macOS notifications; a click shows the session it was about. A newer notification of a session
 *  replaces its older one. Each is kept until it closes, so its click still arrives. */
export class Notices {
  private readonly shown = new Map<string, Notification>();

  constructor(private readonly onClick: (target: NoticeTarget) => void) {}

  show(notice: SessionNotice): { sent: boolean; reason: string } {
    if (!Notification.isSupported()) return { sent: false, reason: "Notifications aren't available on this Mac." };
    this.shown.get(notice.group)?.close();
    const n = new Notification({
      title: notice.title,
      body: notice.message,
      silent: !notice.sound,
      ...(notice.sound ? { sound: notice.sound } : {}),
    });
    const forget = () => {
      if (this.shown.get(notice.group) === n) this.shown.delete(notice.group);
    };
    n.on("click", () => {
      forget();
      this.onClick({ sid: sidOfGroup(notice.group), tty: notice.tty });
    });
    n.on("close", forget);
    this.shown.set(notice.group, n);
    n.show();
    return { sent: true, reason: "" };
  }

  /** Settings › Notifications: one as a session would send it, with the chosen sound. */
  test(sound: string): { sent: boolean; reason: string } {
    return this.show({ title: "terminALL · Test notification", message: "This is how terminALL tells you a session needs you.",
      sound, tty: "", group: "terminall.test" });
  }
}
