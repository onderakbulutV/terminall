import { useEffect, useState } from "react";
import type { CliProvider } from "@shared/agentSetup";
import type { AgentSettings } from "@shared/settings";
import { PROVIDER_CHOICES, PROVIDER_COMMANDS } from "./agentChoices";

type Tools = Record<CliProvider, string | null> | null;

const isCli = (id: string): id is CliProvider => id === "claude-code" || id === "codex" || id === "grok";

/** Who supervises agents: one choice each, with whether its command is installed. */
export function AgentProviders({ provider, onChange }: { provider: AgentSettings["provider"]; onChange(p: AgentSettings["provider"]): void }) {
  const [tools, setTools] = useState<Tools>(null);
  useEffect(() => {
    let current = true;
    void window.terminall.agentSetup.tools().then((t) => current && setTools(t));
    return () => { current = false; };
  }, []);
  return (
    <div role="radiogroup" aria-label="Supervised by" className="flex flex-col gap-2">
      {PROVIDER_CHOICES.map(([id, title, about]) => {
        const version = isCli(id) ? tools?.[id] : "available";
        const missing = isCli(id) && tools !== null && !version;
        return (
          <label key={id} className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 ${
            provider === id ? "border-accent/60 bg-accent/10" : "border-border bg-panel hover:border-border-focus"} ${missing ? "opacity-70" : ""}`}>
            <input type="radio" name="agent-provider" className="mt-0.5 cursor-pointer accent-accent" checked={provider === id}
              disabled={missing} onChange={() => onChange(id)} />
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-body font-medium text-bright">
                {title}
                {isCli(id) && tools !== null && (
                  <span className={`rounded-full px-2 text-body ${version ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>
                    {version || "Not installed"}
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-body text-muted">{about}</span>
              {missing && (
                <span className="mt-0.5 block text-body text-muted">
                  {id === "grok" ? `Install it and sign in once with ${PROVIDER_COMMANDS[id]} in a terminal.` : "Install it in Settings › Coding Agents."}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
