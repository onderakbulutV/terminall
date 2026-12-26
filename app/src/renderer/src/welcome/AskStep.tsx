import { useRef, useState } from "react";
import type { Agent } from "@shared/terminal";
import { AGENTS } from "@shared/terminal";
import type { Workspace } from "@shared/workspaces";
import { Button } from "../components/Button";
import { Composer } from "../components/Composer";
import { Select } from "../components/Select";
import { startChat } from "../store/chats";

const IDEAS = ["Explain how this project is organized", "Look for bugs, without changing anything", "Review my uncommitted changes"];

/** The first request: it starts a chat in the folder and sends it. `why`: what is missing before it can. */
export function AskStep({ agents, workspace, why, onStarted }: { agents: Agent[]; workspace: Workspace | undefined; why: string; onStarted(): void }) {
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Agent | null>(null);
  const [starting, setStarting] = useState(false);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const agent = chosen && agents.includes(chosen) ? chosen : agents[0];
  const start = async () => {
    if (!agent || !workspace) return;
    setStarting(true);
    const started = await startChat(agent, workspace.folders[0], workspace.id, text.trim());
    setStarting(false);
    if (started) onStarted();
  };
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        {IDEAS.map((idea) => <Button key={idea} size="sm" onClick={() => { setText(idea); field.current?.focus(); }}>{idea}</Button>)}
      </div>
      <Composer boxRef={(el) => { field.current = el; }} value={text} onChange={setText} label="Your first request" placeholder="What should it do?"
        rows={2} enterSends send={{ label: "Send", run: () => void start(), can: Boolean(text.trim()) && !why, busy: starting }}
        status={why || undefined}
        tools={agents.length > 1 && (
          <Select aria-label="Who answers" value={agent} onChange={(e) => setChosen(e.target.value as Agent)}>
            {agents.map((a) => <option key={a} value={a}>{AGENTS[a]}</option>)}
          </Select>
        )} />
    </>
  );
}
