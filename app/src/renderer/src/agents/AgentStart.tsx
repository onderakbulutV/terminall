import { useState } from "react";
import { AGENTS, type AgentId } from "@shared/agents";
import { PlusIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { MenuItem, MenuSeparator, SubMenu } from "../components/Menu";
import { openSettings } from "../settings/openSettings";
import { agentFor, named, rememberAgent, type Starts } from "./lastAgent";

const MANY = 8;       // agents a list shows without a field to find one

/** One line of a + menu: a click starts the agent used last, and the line's menu lists the other installed ones. */
export function AgentStart({ what, label, workspace, offered, start }: {
  what: Starts; label: string; workspace?: string; offered: readonly AgentId[]; start(agent: AgentId): void;
}) {
  const [query, setQuery] = useState("");
  const last = agentFor(what, workspace, offered);
  const run = (agent: AgentId) => { rememberAgent(what, workspace, agent); start(agent); };
  const install = <MenuItem icon={<PlusIcon />} onClick={() => openSettings("providers")}>Add a coding agent…</MenuItem>;
  if (!last) return install;
  return (
    <SubMenu icon={<AgentMark agent={last} />} label={label} value={AGENTS[last].name} onPick={() => run(last)}>
      {offered.length > MANY && (
        <div className="ring-on-box px-2 py-1">
          <input aria-label="Find a coding agent" placeholder="Find a coding agent" value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.closest("[role=menu]")?.querySelector<HTMLElement>("[role=menuitem]")?.click(); }}
            className="h-8 w-full rounded-md border border-border bg-bg px-2.5 text-body text-bright outline-none placeholder:text-faint focus:border-accent" />
        </div>
      )}
      {named(offered, query).map((a) => <MenuItem key={a} icon={<AgentMark agent={a} />} checked={a === last} onClick={() => run(a)}>{AGENTS[a].name}</MenuItem>)}
      <MenuSeparator />
      {install}
    </SubMenu>
  );
}
