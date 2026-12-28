import type { AgentAccount } from "@shared/agentAccounts";
import type { AgentInstall } from "@shared/agentInstalls";
import { AGENTS } from "@shared/agents";
import type { ReactNode } from "react";
import { installAgent } from "./agentInstalls";
import { Button, Field } from "./controls";
import { copyText, installText } from "./installText";

const DOT: Record<AgentAccount["state"], string> = { subscription: "bg-ok2", other: "bg-warn", "signed-out": "bg-faint", unknown: "bg-faint" };

function stateText(a: AgentAccount, waiting: boolean): string {
  if (waiting) return a.state === "subscription" ? "Signing out…" : "Signing in…";
  if (a.state === "subscription") return [a.account, a.plan].filter(Boolean).join(" · ") || "Signed in";
  if (a.state === "other") return "Signed in without a subscription";
  return a.state === "unknown" ? "Couldn't check" : "Not signed in";
}

interface AccountProps {
  account?: AgentAccount;
  /** Its sign-in or sign-out hasn't shown yet. */
  waiting: boolean;
  onSignIn(): void;
  /** Without it, a signed-in agent only says so. */
  onSignOut?(): void;
}

interface RowProps extends AccountProps {
  install: AgentInstall;
}

/** A coding agent: whether it is installed and signed in, and the one thing to do next. */
export function ProviderRow(props: RowProps) {
  const { install, ...account } = props;
  return (
    <Field name={AGENTS[install.agent].name} help={copyText(install)}>
      {install.state === "ready" ? <Account {...account}>
        {install.update && <Button title={`Download version ${install.update}`} onClick={() => void installAgent(install.agent)}>Update</Button>}
      </Account> : <Install install={install} />}
    </Field>
  );
}

export const Status = ({ dot, children }: { dot: string; children: string }) => (
  <span className="flex items-center gap-2 text-body text-muted"><span aria-hidden className={`size-2 rounded-full ${dot}`} />{children}</span>
);

/** An installed agent's sign-in and the button that changes it; `children` go between them. */
export function Account({ account, waiting, onSignIn, onSignOut, children }: AccountProps & { children?: ReactNode }) {
  if (!account) return <><Status dot="bg-faint">Checking…</Status>{children}</>;
  return (
    <>
      <Status dot={DOT[account.state]}>{stateText(account, waiting)}</Status>
      {children}
      {account.state === "subscription"
        ? onSignOut && <Button onClick={onSignOut}>Sign Out…</Button>
        : <Button tone="primary" onClick={onSignIn}>Sign In…</Button>}
    </>
  );
}

function Install({ install: i }: { install: AgentInstall }) {
  const text = installText(i);
  if (i.state === "downloading" || i.state === "unpacking") {
    return (
      <>
        <span role="progressbar" aria-label={`Installing ${AGENTS[i.agent].name}`} aria-valuemin={0} aria-valuemax={100}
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
