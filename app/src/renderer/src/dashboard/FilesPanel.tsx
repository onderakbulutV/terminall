import type { FilesPanel as Files } from "@shared/dashboard";
import { ago, oneLine } from "@shared/format";
import { openChanges, toggleFiles } from "../sheets/openViews";
import { FILES_SUB, freshEdit, toolTone } from "./recentPresent";

const COLUMNS = ["When", "Action", "File", "Session", "Folder"];
const BUTTON = "cursor-pointer rounded px-1.5 text-muted hover:bg-row-hover hover:text-bright";

/** The files sessions edited recently: by a tool, or changed on disk in their folders. */
export function FilesPanel({ files, now, selected }: { files: Files; now: number; selected: string | null }) {
  return (
    <section aria-label="Recently edited files" className="flex min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5 text-xs">
        <span className="font-medium text-bright" title={FILES_SUB}>{files.title}</span>
        <span className="flex gap-1">
          <button type="button" className={BUTTON} title="t" onClick={toggleFiles}>{files.all ? "Only selected" : "All"}</button>
          <button type="button" className={BUTTON} title="Git changes (d)" onClick={() => openChanges()}>Git diff</button>
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {files.rows.length ? (
          <table className="w-full border-separate border-spacing-0 font-mono text-xs">
            <thead className="sticky top-0 bg-panel text-left text-faint">
              <tr>{COLUMNS.map((c) => <th key={c} scope="col" className="border-b border-border px-2 py-1 font-sans font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {files.rows.map((f) => (
                <tr key={`${f.ts}:${f.path}`} className="hover:bg-row-hover" title={f.path}>
                  <td className="px-2 py-0.5 whitespace-nowrap">
                    <span style={{ color: f.sid === selected ? f.color : "transparent" }}>▌ </span>
                    <span className={freshEdit(f.ts, now) ? "font-semibold text-ok2" : "text-text"}>{ago(f.ts, now)}</span>
                  </td>
                  <td className={`px-2 py-0.5 ${toolTone(f.tool)}`}>{f.tool}</td>
                  <td className="px-2 py-0.5 font-semibold whitespace-nowrap" style={{ color: f.color }}>{f.name}</td>
                  <td className="px-2 py-0.5 whitespace-nowrap" style={{ color: f.color }}>{oneLine(f.session, 16)}</td>
                  <td className="w-full max-w-0 truncate px-2 py-0.5 text-muted">{f.folder}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-3 py-2 text-xs text-muted">{files.empty}</p>
        )}
      </div>
    </section>
  );
}
