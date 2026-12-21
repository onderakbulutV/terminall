import { useEffect, useState } from "react";
import { useAgentView } from "../sheets/agent/useAgentView";
import { succeed } from "../feedback/feedback";
import { checkRows, MAX_CHECK, withCheck, type CheckRow } from "./checkRows";
import { Field, Group, inputClass, Wide } from "./controls";

/** Settings › Supervisor › Checks before done: a command for each project, run in its folder before an agent there
 *  counts as done. */
export function AgentChecks({ saved, onSave }: { saved: Record<string, string>; onSave(checks: Record<string, string>): Promise<boolean> }) {
  const { view } = useAgentView(5000);
  const rows = checkRows(view?.enabled ? view.agentProjects : [], saved);
  return (
    <Group title="Checks before done" tip={"Before an agent counts as done, terminALL runs the project's check in its folder. A "
      + "failed check goes back to the supervisor with the end of its output, and the agent goes on."}>
      {rows.length ? rows.map((row) => (
        <CheckField key={row.root} row={row} save={async (command) => {
          if (await onSave(withCheck(saved, row.root, command))) {
            succeed("Saved", command.trim() ? `Agents in ${row.name} run it before they are done.` : `${row.name} has no check now.`);
          }
        }} />
      )) : <Wide><p className="text-body text-muted">Open a project to set its check.</p></Wide>}
    </Group>
  );
}

function CheckField({ row, save }: { row: CheckRow; save(command: string): Promise<void> }) {
  const [typed, setTyped] = useState(row.command);
  useEffect(() => setTyped(row.command), [row.command]);
  const commit = () => {
    if (typed.trim() !== row.command) void save(typed);
  };
  return (
    <Field name={<span title={row.root}>{row.name}{!row.open && <span className="ml-1.5 text-muted">(not open)</span>}</span>}>
      <input type="text" spellCheck={false} maxLength={MAX_CHECK} placeholder="No check, for example npm test"
        aria-label={`Check for ${row.name}`} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()} className={`${inputClass} w-80 font-mono`} />
    </Field>
  );
}
