import { useEffect, useState } from "react";
import type { QueryArgs, QueryKind, QueryResult } from "@shared/queries";

export type Loaded<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "error"; error: string };

/** Asks the dashboard a query, again every `everyMs` when given; the answer applies only to the arguments it was
 *  asked with (a later answer for older arguments is dropped). */
export function useQuery<K extends QueryKind>(kind: K, args: QueryArgs<K>, everyMs = 0): Loaded<QueryResult<K>> {
  const [loaded, setLoaded] = useState<Loaded<QueryResult<K>>>({ state: "loading" });
  const key = JSON.stringify(args);
  useEffect(() => {
    let current = true;
    const ask = async () => {
      const reply = await window.terminall.queries.query(kind, JSON.parse(key) as QueryArgs<K>);
      if (!current) return;
      setLoaded(reply.ok ? { state: "ready", value: reply.result as QueryResult<K> } : { state: "error", error: reply.error });
    };
    void ask();
    const timer = everyMs ? setInterval(ask, everyMs) : null;
    return () => {
      current = false;
      if (timer) clearInterval(timer);
    };
  }, [kind, key, everyMs]);
  return loaded;
}
