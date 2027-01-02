import { useEffect, useState } from "react";
import { supervisorAgent, type AgentId } from "@shared/agents";
import type { AgentSettings } from "@shared/settings";
import { PROVIDER_CHOICES } from "./agentChoices";

type Versions = Record<AgentId, string | null> | null;

/** What Ally thinks with: one choice each, with whether its command is installed. */
export function AgentProviders({ provider, onChange }: { provider: AgentSettings["provider"]; onChange(p: AgentSettings["provider"]): void }) {
  const [tools, setTools] = useState<Versions>(null);
  useEffect(() => {
    let current = true;
    void window.terminall.agentSetup.versions().then((t) => current && setTools(t));
    return () => { current = false; };
  }, []);
  return (
    <div role="radiogroup" aria-label="Ally thinks with" className="flex flex-col gap-2">
      {PROVIDER_CHOICES.map(([id, title, about]) => {
        const agent = supervisorAgent(id);
        const version = agent ? tools?.[agent] : "available";
        const missing = agent !== null && tools !== null && !version;
        return (
          <label key={id} className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 ${
            provider === id ? "border-accent/60 bg-accent/10" : "border-border bg-panel hover:border-border-focus"} ${missing ? "opacity-70" : ""}`}>
            <input type="radio" name="agent-provider" className="mt-0.5 cursor-pointer accent-accent" checked={provider === id}
              disabled={missing} onChange={() => onChange(id)} />
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-body font-medium text-bright">
                {title}
                {agent !== null && tools !== null && (
                  <span className={`rounded-full px-2 text-body ${version ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>
                    {version || "Not installed"}
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-body text-muted">{about}</span>
              {missing && (
                <span className="mt-0.5 block text-body text-muted">
                  Install it in Settings › Providers.
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
