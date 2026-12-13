import { useState } from "react";
import { STEP_AGENTS, type LibraryEntry, type ParamValues } from "@shared/library";
import { shortPath } from "@shared/format";
import { useDashboard } from "../../store/dashboard";
import { notify } from "../../store/toasts";
import { handOffChain } from "./chainHandoff";
import { EntryButtons, type EntryActions } from "./EntryDetail";
import { kindLine, stepWaits } from "./libraryModel";
import { ParamFields } from "./ParamFields";
import { Select } from "../../components/Select";
import { Actions, Button, Field, Label } from "./ui";

/** A chain template: its steps, its parameters, a project, and one button that makes the cards. */
export function ChainDetail({ entry, values, onValues, actions, close }: {
  entry: LibraryEntry; values: ParamValues; onValues(values: ParamValues): void; actions: EntryActions; close(): void;
}) {
  const projects = useDashboard((s) => s.state?.projects ?? []);
  const home = useDashboard((s) => s.state?.home ?? "");
  const [root, setRoot] = useState(projects[0]?.path ?? "");
  const [busy, setBusy] = useState(false);

  const make = async () => {
    const id = entry.id, sent = { ...values }, project = root || projects[0]?.path || "";
    setBusy(true);
    const filled = await window.terminall.library.chain(id, sent);
    const made = "error" in filled ? filled : await handOffChain({ origin: `From the library: ${entry.name}`, steps: filled.steps, root: project });
    setBusy(false);
    if ("error" in made) {
      notify(made.error, "warning", 6);
      return;
    }
    close();
    notify(`${made.cards} task cards made — review them, then approve the chain`, "information", 4);
  };

  return (
    <div>
      <h3 className="text-sm font-medium text-bright">{entry.name}</h3>
      <p className="mt-0.5 text-xs text-muted">{kindLine(entry)}</p>
      <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-xs text-text">
        {entry.steps.map((step, i) => (
          <li key={i}>
            <b className="text-bright">{STEP_AGENTS[step.agent]}: </b>{step.text}
            <span className="text-muted">{stepWaits(step, i)}</span>
          </li>
        ))}
      </ol>
      <ParamFields params={entry.params} values={values} onChange={onValues} />
      <Label>Project</Label>
      <Field label="Project">
        <Select value={root} onChange={(e) => setRoot(e.target.value)}>
          {projects.map((p) => <option key={p.path} value={p.path}>{p.name} — {shortPath(p.path, home)}</option>)}
        </Select>
      </Field>
      {!projects.length && <p className="mt-1 text-xs text-muted">No project is open — open a session in one first.</p>}
      <p className="mt-2 text-[11px] text-muted">
        Each step goes to an open session of its agent in that project; one that has none waits for you to choose. The
        cards start unapproved, and nothing is sent until you approve the chain and its steps.
      </p>
      <Actions>
        <Button primary disabled={!projects.length || busy} onClick={() => void make()}>Make the chain's cards</Button>
        <EntryButtons actions={actions} />
      </Actions>
    </div>
  );
}
