import { useCallback, useEffect, useState } from "react";
import { keepSame } from "@shared/keepSame";
import type { QueryArgs, QueryKind, QueryResult } from "@shared/queries";
import type { Loaded } from "../sheets/useQuery";

/** Like useQuery, with a way to ask again at once (after a change the window made). The answer applies only to the
 *  arguments it was asked with; the one shown stays until a newer one comes. */
export function useReloadable<K extends QueryKind>(kind: K, args: QueryArgs<K>, everyMs = 0): [Loaded<QueryResult<K>>, () => void] {
  const [loaded, setLoaded] = useState<Loaded<QueryResult<K>>>({ state: "loading" });
  const [round, setRound] = useState(0);
  const key = JSON.stringify(args);
  useEffect(() => {
    let current = true;
    let asking = false;                          // a slow answer isn't asked for again before it comes
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        const reply = await window.terminall.queries.query(kind, JSON.parse(key) as QueryArgs<K>);
        if (!current) return;
        const next: Loaded<QueryResult<K>> = reply.ok ? { state: "ready", value: reply.result as QueryResult<K> } : { state: "error", error: reply.error };
        setLoaded((prev) => keepSame(prev, next));         // the same answer again draws nothing again
      } finally {
        asking = false;
      }
    };
    void ask();
    const timer = everyMs ? setInterval(ask, everyMs) : null;
    return () => {
      current = false;
      if (timer) clearInterval(timer);
    };
  }, [kind, key, everyMs, round]);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return [loaded, reload];
}
