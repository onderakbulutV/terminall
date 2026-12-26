import { useEffect, useRef } from "react";
import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentInstall } from "@shared/agentInstalls";
import { AGENTS } from "@shared/terminal";
import { buttonClass } from "../components/Button";
import { signInAgent, signOutAgent, useAgentAccounts } from "./agentAccounts";
import { installAgent, useAgentInstalls, useGrok } from "./agentInstalls";
import { Button, Field, Group, Note } from "./controls";
import { copyText, installText } from "./installText";

const DOT: Record<AgentAccount["state"], string> = { subscription: "bg-ok2", other: "bg-warn", "signed-out": "bg-faint", unknown: "bg-faint" };

function stateText(a: AgentAccount, waiting: boolean): string {
  if (waiting) return a.state === "subscription" ? "Signing out…" : "Signing in…";
  if (a.state === "subscription") return [a.account, a.plan].filter(Boolean).join(" · ") || "Signed in";
  if (a.state === "other") return "Signed in without a subscription";
  return a.state === "unknown" ? "Couldn't check" : "Not signed in";
}

/** Settings › Providers: each coding agent's copy on this Mac and its sign-in with your own subscription, one row each. */
export function ProvidersPage() {
  const installs = useAgentInstalls();
  const { accounts, waiting, reload } = useAgentAccounts();
  // an agent that was just installed can be asked who is signed in
  const ready = installs?.filter((i) => i.state === "ready").length ?? 0;
  const before = useRef(ready);
  useEffect(() => {
    if (ready > before.current) reload();
    before.current = ready;
  }, [ready, reload]);
  return (
    <>
      <Group>
        {!installs && <Field name="Checking…" />}
        {installs?.map((i) => (
          <Field key={i.agent} name={AGENTS[i.agent]} help={copyText(i)}>
            {i.state === "ready"
              ? <Account install={i} account={accounts?.find((a) => a.agent === i.agent)} waiting={waiting === i.agent} />
              : <Install install={i} />}
          </Field>
        ))}
        {installs && <Grok />}
      </Group>
      <Note>Signing in opens a terminal here, and you finish in your browser. terminALL never sees your password or token.</Note>
    </>
  );
}

const Status = ({ dot, children }: { dot: string; children: string }) => (
  <span className="flex items-center gap-2 text-body text-muted"><span aria-hidden className={`size-2 rounded-full ${dot}`} />{children}</span>
);

function Account({ install, account, waiting }: { install: AgentInstall; account?: AgentAccount; waiting: boolean }) {
  const update = install.update && <Button title={`Download version ${install.update}`} onClick={() => void installAgent(install.agent)}>Update</Button>;
  if (!account) return <><Status dot="bg-faint">Checking…</Status>{update}</>;
  return (
    <>
      <Status dot={DOT[account.state]}>{stateText(account, waiting)}</Status>
      {update}
      {account.state === "subscription"
        ? <Button onClick={() => void signOutAgent(account.agent)}>Sign Out…</Button>
        : <Button tone="primary" onClick={() => signInAgent(account.agent)}>Sign In…</Button>}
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

function Install({ install: i }: { install: AgentInstall }) {
  const text = installText(i);
  if (i.state === "downloading" || i.state === "unpacking") {
    return (
      <>
        <span role="progressbar" aria-label={`Installing ${AGENTS[i.agent]}`} aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.floor(i.progress * 100)} aria-valuetext={text} className="h-1.5 w-28 overflow-hidden rounded-full bg-border">
          <span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${i.progress * 100}%` }} />
        </span>
        <span className="w-36 text-right text-body text-muted tabular-nums">{text}</span>
        <Button onClick={() => void window.terminall.agentSetup.cancelInstall(i.agent)}>Cancel</Button>
      </>
    );
  }
  return (
    <>
      <Status dot={i.state === "restart" ? "bg-warn" : "bg-faint"}>{text}</Status>
      {i.state === "missing" && <Button tone="primary" onClick={() => void installAgent(i.agent)}>Install</Button>}
    </>
  );
}
