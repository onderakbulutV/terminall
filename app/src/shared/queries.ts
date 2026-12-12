// Questions the window asks the dashboard when it needs them (a view opens), rather than every second. Each
// query names its arguments and its answer here, so both sides agree on the shapes. The answers' types live in
// shared/ (the window can't import the core).

export interface ReplyTurn {
  role: "you" | "claude";
  time: string;    // "14:05", local time
  text: string;
}

/** A session's latest messages, oldest first. */
export interface Replies {
  title: string;
  agent: string;
  sub: string;
  working: boolean;
  turns: ReplyTurn[];
}

/** Every query: its arguments and its answer. A view adds its own here. */
export interface Queries {
  replies: { args: { sid: string }; result: Replies | null };
}

export type QueryKind = keyof Queries;
export type QueryArgs<K extends QueryKind> = Queries[K]["args"];
export type QueryResult<K extends QueryKind> = Queries[K]["result"];

/** What a query returns over the wire: its answer, or why there is none. */
export type QueryReply<K extends QueryKind> = { ok: true; result: QueryResult<K> } | { ok: false; error: string };

export const QueryChannel = "dashboard:query";

export interface QueryApi {
  query<K extends QueryKind>(kind: K, args: QueryArgs<K>): Promise<QueryReply<K>>;
}
