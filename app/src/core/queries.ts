// The dashboard thread's answers to the window's queries (shared/queries.ts), one handler per kind.
import type { QueryArgs, QueryKind, QueryReply, QueryResult } from "@shared/queries";
import type { Dashboard } from "./dashboard";
import { replies } from "./timeline/replies";

/** What a handler can read: the dashboard as of its last refresh, and the time. */
export interface QueryContext {
  dashboard: Dashboard;
  now: number;
}

type Handlers = { [K in QueryKind]: (args: QueryArgs<K>, ctx: QueryContext) => QueryResult<K> | Promise<QueryResult<K>> };

const handlers: Handlers = {
  replies: ({ sid }, { dashboard, now }) => {
    const s = dashboard.sessions.find((x) => x.sid === sid);
    return s ? replies(s, now) : null;
  },
};

/** Answers one query; a handler that throws becomes an error the window can show. */
export async function answer<K extends QueryKind>(kind: K, args: QueryArgs<K>, ctx: QueryContext): Promise<QueryReply<K>> {
  const handler = (handlers as Record<string, ((a: unknown, c: QueryContext) => unknown) | undefined>)[kind];
  if (!handler) return { ok: false, error: `Unknown query ${String(kind)}.` };
  try {
    return { ok: true, result: (await handler(args, ctx)) as QueryResult<K> };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
