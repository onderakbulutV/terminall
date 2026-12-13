import type { SettingsView } from "@shared/settings";
import { columnLabel, SESSION_COLUMNS } from "../dashboard/columns";
import { useSettings } from "../store/settings";
import { Group, Note, Wide } from "./controls";

/** Settings › Columns: which columns the sessions table shows. A table can't hide every column. */
export function ColumnsPage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  const hidden = view.settings.hidden_columns;
  const flip = (id: string, shown: boolean) => {
    const off = new Set(hidden.sessions);
    if (shown) off.delete(id);
    else off.add(id);
    void change({ hidden_columns: { ...hidden, sessions: [...off] } });
  };
  return (
    <>
      <Group title="Sessions">
        <Wide>
          <div className="flex flex-wrap gap-2">
            {SESSION_COLUMNS.map(([id, label]) => (
              <label key={id} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-bar px-2.5 py-1 text-xs text-text hover:border-border-focus">
                <input type="checkbox" className="cursor-pointer accent-accent" checked={!hidden.sessions.includes(id)}
                  onChange={(e) => flip(id, e.target.checked)} />
                {columnLabel(label)}
              </label>
            ))}
          </div>
        </Wide>
      </Group>
      <Note>Tags shows only while a session has a tag. Doing and Model are on each session's second line.</Note>
    </>
  );
}
