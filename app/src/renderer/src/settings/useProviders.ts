import { useEffect, useRef } from "react";
import { useAgentAccounts } from "./agentAccounts";
import { useAgentInstalls } from "./agentInstalls";

/** Claude Code and Codex: each one's copy on this Mac and its sign-in, asked again once one was installed. */
export function useProviders() {
  const installs = useAgentInstalls();
  const { accounts, waiting, reload } = useAgentAccounts();
  const ready = installs?.filter((i) => i.state === "ready").length ?? 0;
  const before = useRef(ready);
  useEffect(() => {
    if (ready > before.current) reload();
    before.current = ready;
  }, [ready, reload]);
  return { installs, accounts, waiting };
}
