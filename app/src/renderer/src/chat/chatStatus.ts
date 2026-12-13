import type { ChatStatus } from "@shared/chat";

/** A chat's status as the session marks show it. */
export const chatStatusIcon = (status: ChatStatus): "working" | "input?" | "idle" | "closed" =>
  status === "working" ? "working" : status === "waiting" ? "input?" : status === "ended" ? "closed" : "idle";

/** A chat's status in words. */
export const chatStatusLabel = (status: ChatStatus): string =>
  ({ starting: "starting", working: "working", waiting: "waiting for you", idle: "ready", ended: "ended" })[status];
