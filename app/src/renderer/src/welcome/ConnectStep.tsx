import type { ReactNode } from "react";
import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentInstall } from "@shared/agentInstalls";
import type { ModelProvider } from "@shared/agentModels";
import { Group } from "../settings/controls";
import { ProviderRow } from "../settings/ProviderRow";
import { signInAndReturn } from "./welcome";

export function ConnectStep({ installs, accounts, waiting, next }: {
  installs: AgentInstall[] | null; accounts: AgentAccount[] | null; waiting: ModelProvider | null; next: ReactNode;
}) {
  if (!installs) return <p className="text-body text-muted">Checking…</p>;
  return (
    <>
      <Group>
        {installs.map((i) => (
          <ProviderRow key={i.agent} install={i} account={accounts?.find((a) => a.agent === i.agent)} waiting={waiting === i.agent}
            onSignIn={() => signInAndReturn(i.agent)} />
        ))}
      </Group>
      <div className="-mt-3 flex items-center justify-between gap-4">
        <p className="text-body text-muted">You sign in on the agent's own page. terminALL never sees your password.</p>
        {next}
      </div>
    </>
  );
}
