import { AGENT_IDS, AGENTS, isPackaged, type AgentId } from "@shared/agents";
import { useEffect } from "react";
import type { AgentAccount } from "@shared/agentAccounts";
import { buttonClass } from "../components/Button";
import { signInAgent, signOutAgent } from "./agentAccounts";
import { useOwnVersion } from "./agentInstalls";
import { Field, Group, Note } from "./controls";
import { Account, ProviderRow, Status } from "./ProviderRow";
import { useProviders } from "./useProviders";

/** Settings › Providers: each coding agent's copy on this Mac and its sign-in with your own subscription, one row each. */
export function ProvidersPage() {
  const { installs, accounts, waiting, reload } = useProviders();
  return (
    <>
      <Group>
        {!installs && <Field name="Checking…" />}
        {installs?.map((i) => (
          <ProviderRow key={i.agent} install={i} account={accounts?.find((a) => a.agent === i.agent)} waiting={waiting === i.agent}
            onSignIn={() => signInAgent(i.agent)} onSignOut={() => void signOutAgent(i.agent)} />
        ))}
        {installs && AGENT_IDS.filter((a) => !isPackaged(a)).map((agent) => (
          <OwnAgent key={agent} agent={agent} account={accounts?.find((a) => a.agent === agent)} waiting={waiting === agent} reload={reload} />
        ))}
      </Group>
      <Note>Signing in opens a terminal here, and you finish in your browser. terminALL never sees your password or token.</Note>
    </>
  );
}

/** An agent you install yourself; agents can give it steps once it is there. */
function OwnAgent({ agent, account, waiting, reload }: { agent: AgentId; account?: AgentAccount; waiting: boolean; reload: () => void }) {
  const version = useOwnVersion(agent);
  const { name, help } = AGENTS[agent];
  useEffect(() => { if (version) reload(); }, [version, reload]);
  return (
    <Field name={name} help={version ? `Version ${version.replace(/^v/, "")}, the copy you installed. Agents can give it steps in the background.`
      : `terminALL finds ${name} once you install it. Agents can then give it steps in the background.`}>
      {version ? <Account account={account} waiting={waiting} onSignIn={() => signInAgent(agent)} onSignOut={() => void signOutAgent(agent)} />
        : <Status dot="bg-faint">{version === undefined ? "Checking…" : "Not installed"}</Status>}
      {version === null && help && <a href={help} target="_blank" rel="noreferrer" className={buttonClass()}>How to install</a>}
    </Field>
  );
}
