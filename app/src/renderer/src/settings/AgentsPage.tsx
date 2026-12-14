import type { AgentSettings, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { Field, Group, Note, Select } from "./controls";

/** Settings › Agents: how long a step an agent sends to a session may be. */
export function AgentsPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const s = view.settings.agent;
  const set = (part: Partial<AgentSettings>) => change({ agent: { ...s, ...part } });
  return (
    <>
      <Group title="Steps">
        <Field name="Longest step" help="The most characters a step's goal, changes, constraints and checks may have together.">
          <Select aria-label="Longest step" value={String(s.step_limit)} onChange={(e) => void set({ step_limit: Number(e.target.value) })}>
            {view.agent.stepLimits.map((n) => <option key={n} value={n}>{`${n.toLocaleString("en-US")} characters`}</option>)}
          </Select>
        </Field>
      </Group>
      <Note>
        Agents aim for about 1,500 characters a step: a short prompt keeps a session on the work. A longer step is sent
        back once to be shortened; if it is still too long, it is written whole to a file outside the project and the
        session gets a short prompt that points to it.
      </Note>
    </>
  );
}
