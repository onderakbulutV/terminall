import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { withKind } from "../agentDraft";
import { blankType, typeEditing, typeLine, type AgentKind } from "../agentKinds";
import { useAgents } from "../agentsStore";
import { Button, PILL, TwoClicks } from "../ui";
import { TypeEditor } from "./TypeEditor";
import { useKinds } from "./useKinds";
import { succeed } from "../../../feedback/feedback";

/** Agent types: Ally's own way first, then yours, each with what it works through and how many sessions it needs, with
 *  Use, Duplicate, Edit and Delete; and the editor, for a new type or one of yours. */
export function AgentTypesPane() {
  const { reload } = useAgentContext();
  const { kinds } = useKinds();
  const editing = useAgents((s) => s.editing);
  const edit = (t: AgentKind | null, copy = false) =>
    useAgents.getState().set({ editing: { key: Date.now(), fields: t ? typeEditing(t, copy) : blankType() } });
  const use = (t: AgentKind) => {
    const s = useAgents.getState();
    if (s.draft) s.update(withKind(s.draft, t));
    s.set({ selected: "new" });
  };
  const remove = async (t: AgentKind) => {
    const r = await call("agentTypeDelete", { id: t.id });
    if (!warnIf(r)) succeed(`“${t.label}” deleted`);
    await reload();
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-5 text-body">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-headline font-bold text-bright">Agent types</h2>
            <p className="text-muted">
              You don't need one: Ally decides how each piece of work is done. Make a type of your own for work that always goes
              the same way, such as a security review. An agent keeps its type as it was when it started.
            </p>
          </div>
          <Button small onClick={() => edit(null)}>New agent type</Button>
        </div>
        {editing && <TypeEditor key={editing.key} start={editing.fields} />}
        {kinds.map((t) => (
          <div key={t.id} className="flex items-start gap-3 rounded-lg border border-border bg-panel px-3 py-2">
            <div className="min-w-0 flex-1">
              <p><b className="text-bright">{t.label}</b>{t.builtin && <span className={`${PILL} ml-2`}>built in</span>}</p>
              {t.about && <p className="text-muted">{t.about}</p>}
              <p className="text-body text-faint">{typeLine(t)}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-1">
              <Button small primary onClick={() => use(t)}>Use</Button>
              <Button small onClick={() => edit(t, true)}>Duplicate</Button>
              {!t.builtin && <Button small onClick={() => edit(t)}>Edit</Button>}
              {!t.builtin && <TwoClicks label="Delete" ask="Delete it? Agents already working keep it" act={() => remove(t)} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
