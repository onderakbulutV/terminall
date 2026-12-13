import { useEffect, useRef } from "react";
import type { AgentView } from "@shared/agent";
import { draftSettlement } from "../requestRules";
import { useRequests } from "../requestsStore";

/** Settles the request being drafted once the chat has finished it: the field is emptied when it worked (and still
 *  holds what was sent), kept when not. Checked on every new view and every second, so a drafting that stopped
 *  without an outcome is let go too. */
export function useDraftSettlement(view: AgentView | null): void {
  const latest = useRef(view);
  latest.current = view;
  useEffect(() => {
    const settle = () => {
      const { pending, request, setPending, setRequest } = useRequests.getState();
      const data = latest.current;
      if (!pending || !data || !data.enabled) return;
      const how = draftSettlement(pending, data, request, Date.now());
      if (how === "wait") return;
      setPending(null);
      if (how === "clear") setRequest("");
    };
    settle();
    const timer = setInterval(settle, 1000);
    return () => clearInterval(timer);
  }, [view]);
}
