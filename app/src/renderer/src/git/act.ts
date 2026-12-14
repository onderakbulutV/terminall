// Running one of the Git panel's actions from the window: the query, its failure worded for a notice, and a fresh read
// of every Git view that shows the repository.
import type { QueryArgs, QueryKind, QueryResult } from "@shared/queries";
import { fail } from "../feedback/feedback";
import { useGitRound } from "./refresh";

/** Runs the action; its result, or null when it failed (the reason is shown with `failure` as its title). */
export async function gitAct<K extends QueryKind>(kind: K, args: QueryArgs<K>, failure: string): Promise<QueryResult<K> | null> {
  const reply = await window.terminall.queries.query(kind, args);
  useGitRound.getState().bump();
  if (!reply.ok) {
    fail(reply.error, failure);
    return null;
  }
  return reply.result as QueryResult<K>;
}
