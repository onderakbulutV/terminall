import { useEffect, useState } from "react";
import { keepSame } from "@shared/keepSame";
import { problemText } from "@shared/problems";
import type { ModelLists } from "./modelChoices";

/** How often the lists are asked again while shown: the core keeps them a few minutes, so this is cheap. */
const EVERY_MS = 60_000;

export interface AgentModels {
  lists: ModelLists;
  /** No answer yet (a first discovery can take a few seconds). */
  loading: boolean;
  /** Why the lists couldn't be read ("" when they could), worded for the user. */
  problem: string;
}

/** The models each agent's CLI lists, from the dashboard's shared catalog; nothing is asked while `active` is false. */
export function useAgentModels(active = true): AgentModels {
  const [state, setState] = useState<AgentModels>({ lists: {}, loading: true, problem: "" });
  useEffect(() => {
    if (!active) return;
    let current = true;
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        const reply = await window.terminall.queries.query("agentModels", {});
        if (!current) return;
        // a failed ask keeps the lists it had
        setState((prev) => keepSame(prev, reply.ok ? { lists: reply.result, loading: false, problem: "" }
          : { lists: prev.lists, loading: false, problem: problemText(reply.error) }));
      } finally {
        asking = false;
      }
    };
    void ask();
    const timer = setInterval(ask, EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [active]);
  return state;
}
