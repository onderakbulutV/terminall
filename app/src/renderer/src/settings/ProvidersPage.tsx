import { buttonClass } from "../components/Button";
import { signInAgent, signOutAgent } from "./agentAccounts";
import { useGrok } from "./agentInstalls";
import { Button, Field, Group, Note } from "./controls";
import { ProviderRow, Status } from "./ProviderRow";
import { useProviders } from "./useProviders";

/** Settings › Providers: each coding agent's copy on this Mac and its sign-in with your own subscription, one row each. */
export function ProvidersPage() {
  const { installs, accounts, waiting } = useProviders();
  return (
    <>
      <Group>
        {!installs && <Field name="Checking…" />}
        {installs?.map((i) => (
          <ProviderRow key={i.agent} install={i} account={accounts?.find((a) => a.agent === i.agent)} waiting={waiting === i.agent}
            onSignIn={() => signInAgent(i.agent)} onSignOut={() => void signOutAgent(i.agent)} />
        ))}
        {installs && <Grok />}
      </Group>
      <Note>Signing in opens a terminal here, and you finish in your browser. terminALL never sees your password or token.</Note>
    </>
  );
}

/** Grok, which you install yourself; agents can give it steps once it is there. */
function Grok() {
  const version = useGrok();
  return (
    <Field name="Grok" help={version ? `Version ${version.replace(/^v/, "")}, the copy you installed. Agents can give it steps in the background.`
      : "terminALL finds Grok once you install it. Agents can then give it steps in the background."}>
      <Status dot={version ? "bg-ok2" : "bg-faint"}>{version === undefined ? "Checking…" : version ? "Installed" : "Not installed"}</Status>
      {version && <Button onClick={() => signInAgent("grok")}>Sign In…</Button>}
      {version === null && <a href="https://docs.x.ai/build/overview" target="_blank" rel="noreferrer" className={buttonClass()}>How to install</a>}
    </Field>
  );
}
