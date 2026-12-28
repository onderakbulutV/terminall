import { useEffect, useRef } from "react";
import { useAgentAccounts } from "./agentAccounts";
import { useAgentInstalls } from "./agentInstalls";

/** Claude Code's and Codex's copies on this Mac, and every agent's sign-in, asked again once one was installed. */
export function useProviders() {
  const installs = useAgentInstalls();
  const { accounts, waiting, reload } = useAgentAccounts();
  const ready = installs?.filter((i) => i.state === "ready").length ?? 0;
  const before = useRef(ready);
  useEffect(() => {
    if (ready > before.current) reload();
    before.current = ready;
  }, [ready, reload]);
  return { installs, accounts, waiting, reload };
}
