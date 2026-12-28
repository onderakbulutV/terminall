import { useEffect, useState } from "react";
import { AGENTS } from "@shared/agents";
import { Button } from "../components/Button";
import { useProviders } from "../settings/useProviders";
import type { SheetProps } from "../sheets/registry";
import { useDashboard } from "../store/dashboard";
import { useWorkspaces } from "../store/workspaces";
import { AskStep } from "./AskStep";
import { ConnectStep } from "./ConnectStep";
import { FolderStep } from "./FolderStep";
import { StepCard } from "./StepCard";
import { connectedAgents, isDone, offeredProjects, openStep, whyNotYet, type Step } from "./steps";
import { markWelcomeSeen } from "./welcome";

/** The first steps: connect a coding agent, choose a folder, ask for something. */
export function WelcomeView({ close }: SheetProps) {
  const { installs, accounts, waiting } = useProviders();
  const workspaces = useWorkspaces((s) => s.workspaces);
  const projects = useDashboard((s) => s.state?.projects) ?? [];
  const home = useDashboard((s) => s.state?.home) ?? "";
  const [chosen, setChosen] = useState<Step | null>(null);
  const [skipped, setSkipped] = useState<Step[]>([]);

  const agents = connectedAgents(installs, accounts);
  const workspace = workspaces.at(-1);                       // the one just added
  useEffect(() => setChosen(null), [agents.length, workspaces.length]);      // something was done: on to the next step
  const progress = { connected: agents, folder: Boolean(workspace) };
  const open = openStep(progress, chosen, skipped);
  const next = (step: Step) => (
    <Button variant="ghost" onClick={() => { setSkipped([...skipped, step]); setChosen(null); }}>{isDone(step, progress) ? "Next" : "Not now"}</Button>
  );
  const finish = () => { markWelcomeSeen(); close(); };
  const card = (step: Step) => ({ done: isDone(step, progress), open: open === step, onOpen: () => setChosen(step) });

  return (
    <div className="mx-auto max-w-2xl px-8 py-12">
      <h1 className="text-headline font-bold text-bright">Welcome to terminALL</h1>
      <p className="mt-1 mb-7 text-title text-muted">Three steps to your first answer from a coding agent.</p>
      <ol className="flex flex-col gap-3">
        <StepCard n={1} title="Connect a coding agent" about="Use the Claude or ChatGPT subscription you already have."
          summary={agents.map((a) => AGENTS[a].name).join(", ")} {...card("connect")}>
          <ConnectStep installs={installs} accounts={accounts} waiting={waiting} next={next("connect")} />
        </StepCard>
        <StepCard n={2} title="Choose a folder" about="A project you work on. Its chats, terminals and branches are listed under it."
          summary={workspace?.name ?? ""} {...card("folder")}>
          <FolderStep projects={offeredProjects(projects, home, workspaces)} home={home} next={next("folder")} />
        </StepCard>
        <StepCard n={3} title="Ask for something" about="It opens as a chat. You allow each change before it is made." summary="" {...card("ask")}>
          <AskStep agents={agents} workspace={workspace} why={whyNotYet(progress)} onStarted={finish} />
        </StepCard>
      </ol>
      <div className="mt-6 flex items-center justify-between gap-4">
        <p className="text-body text-faint">Search for “first steps” (⌘K) to open this again.</p>
        <Button variant="ghost" onClick={finish}>Close</Button>
      </div>
    </div>
  );
}
