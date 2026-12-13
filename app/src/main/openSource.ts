import type { OpenNow, RowInfo } from "@shared/openNow";
import type { QueryArgs, QueryKind, QueryResult } from "@shared/queries";
import type { DashboardService } from "./dashboard";
import type { OpenSource } from "./library";

/** What is open, asked of the dashboard's thread (a query it can't answer becomes an error). */
export function openSource(dashboard: DashboardService): OpenSource {
  const ask = async <K extends QueryKind>(kind: K, args: QueryArgs<K>): Promise<QueryResult<K>> => {
    const reply = await dashboard.query(kind, args);
    if (!reply.ok) throw new Error(reply.error);
    return reply.result as QueryResult<K>;
  };
  return {
    row: (sid): Promise<RowInfo | null> => ask("row", { sid }),
    openNow: (): Promise<OpenNow> => ask("openNow", {}),
  };
}
