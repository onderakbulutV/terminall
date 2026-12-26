import type { SessionRow } from "@shared/dashboard";

export interface SessionGroups {
  /** Waiting for you first, then working, then the selected one when it is idle. */
  active: SessionRow[];
  idle: SessionRow[];
  closed: SessionRow[];
}

/** The overview's sessions by what they need from you; `selected` always stays in view. */
export function groupSessions(rows: readonly SessionRow[], selected: string | null): SessionGroups {
  const live = rows.filter((r) => r.live);
  const waiting = live.filter((r) => r.attention);
  const working = live.filter((r) => !r.attention && r.status === "working");
  const rest = live.filter((r) => !waiting.includes(r) && !working.includes(r));
  return {
    active: [...waiting, ...working, ...rest.filter((r) => r.sid === selected)],
    idle: rest.filter((r) => r.sid !== selected),
    closed: rows.filter((r) => !r.live),
  };
}

export const idleLabel = (n: number): string => `${n} idle ${n === 1 ? "session" : "sessions"}`;
