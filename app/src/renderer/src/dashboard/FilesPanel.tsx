import type { FilesPanel as Files } from "@shared/dashboard";
import { ago, oneLine } from "@shared/format";
import { openChanges, toggleFiles } from "../sheets/openViews";
import { FILES_SUB, freshEdit, toolTone } from "./recentPresent";
import { HEAD_BUTTON, PanelHead } from "./PanelHead";

const COLUMNS = ["When", "Action", "File", "Session", "Folder"];

/** The files sessions edited recently: by a tool, or changed on disk in their folders. */
export function FilesPanel({ files, now, selected }: { files: Files; now: number; selected: string | null }) {
  return (
    <section aria-label="Recently edited files" className="flex min-h-0 flex-col">
      <PanelHead title={<span title={FILES_SUB}>{files.title}</span>} actions={<>
        <button type="button" className={HEAD_BUTTON} title="t" onClick={toggleFiles}>{files.all ? "Only selected" : "All"}</button>
        <button type="button" className={HEAD_BUTTON} title="Git changes (d)" onClick={() => openChanges()}>Git diff</button>
      </>} />
      <div className="min-h-0 flex-1 overflow-auto">
        {files.rows.length ? (
          <table className="w-full border-separate border-spacing-0 font-mono text-body">
            <thead className="sticky top-0 bg-panel text-left text-faint">
              <tr>{COLUMNS.map((c) => <th key={c} scope="col" className="border-b border-border px-2 py-1.5 font-sans font-medium text-muted">{c}</th>)}</tr>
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
          <p className="px-3 py-2 text-body text-muted">{files.empty}</p>
        )}
      </div>
    </section>
  );
}
