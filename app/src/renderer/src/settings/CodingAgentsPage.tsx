import type { AgentAccount } from "@shared/agentAccounts";
import { AGENTS } from "@shared/terminal";
import { signInAgent, signOutAgent, useAgentAccounts } from "./agentAccounts";
import { Button, Field, Group, Note } from "./controls";

const DOT: Record<AgentAccount["state"], string> = { subscription: "bg-ok2", other: "bg-warn", "signed-out": "bg-faint", unknown: "bg-faint" };

function stateText(a: AgentAccount, waiting: boolean): string {
  if (waiting) return a.state === "subscription" ? "Signing out…" : "Signing in…";
  if (a.state === "subscription") return [a.account, a.plan].filter(Boolean).join(" · ") || "Signed in";
  if (a.state === "other") return "Signed in without a subscription";
  return a.state === "unknown" ? "Couldn't check" : "Not signed in";
}

/** Settings › Coding Agents: each agent's sign-in with your own subscription, one row each. */
export function CodingAgentsPage() {
  const { accounts, waiting } = useAgentAccounts();
  return (
    <>
      <Group>
        {!accounts && <Field name="Checking…" />}
        {accounts?.map((a) => (
          <Field key={a.agent} name={AGENTS[a.agent]}>
            <span className="flex items-center gap-2 text-body text-muted">
              <span aria-hidden className={`size-2 rounded-full ${DOT[a.state]}`} />{stateText(a, waiting === a.agent)}
            </span>
            {a.state === "subscription"
              ? <Button onClick={() => void signOutAgent(a.agent)}>Sign Out…</Button>
              : <Button tone="primary" onClick={() => signInAgent(a.agent)}>Sign In…</Button>}
          </Field>
        ))}
      </Group>
      <Note>Signing in opens a terminal here, and you finish in your browser. terminALL never sees your password or token.</Note>
    </>
  );
}
