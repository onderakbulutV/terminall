import { useEffect, useRef, useState } from "react";
import { Button, IconOnlyButton } from "../components/Button";
import { EditIcon, EyeIcon } from "../components/icons";
import { Markdown } from "../components/Markdown";
import { delimiterFor, parseCsv } from "./csv";
import { previewOf } from "./fileKinds";
import { useFileStates, type FileSession } from "./fileSessions";

/** An open text in its editor, with its preview when it has one, and what to do when it changed on disk meanwhile.
 *  It fills its place, which is positioned. */
export function TextEditor({ session, active }: { session: FileSession; active: boolean }) {
  const [previewText, setPreviewText] = useState(() => session.text);
  const state = useFileStates((s) => s.files[session.id]);
  const box = useRef<HTMLDivElement>(null);
  const preview = previewOf(session.source.path);
  const showPreview = !!preview && !!state?.preview;

  useEffect(() => {
    if (!box.current || showPreview) return;
    session.mount(box.current);
    if (active) session.view.focus();
  }, [session, showPreview, active]);
  // the preview follows a text that changed under it (a note kept, a new version loaded)
  useEffect(() => { if (showPreview) setPreviewText(session.text); }, [session, showPreview, state]);

  return (
    <div className="absolute inset-0 flex flex-col">
      {state?.stale && (
        <div className="flex shrink-0 items-center gap-3 border-b border-warn/40 bg-warn/10 px-4 py-2 text-body">
          <span className="min-w-0 flex-1 text-text">This file changed on disk while you were editing it.</span>
          <Button variant="secondary" size="sm" onClick={() => void session.reload()}>Load the new version</Button>
          <Button variant="ghost" size="sm" onClick={() => useFileStates.getState().patch(session.id, { stale: false })}>Keep mine</Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {preview && (
          <IconOnlyButton label={showPreview ? "Edit" : "Preview"} size="sm" aria-pressed={showPreview}
            onClick={() => { setPreviewText(session.text); useFileStates.getState().patch(session.id, { preview: !showPreview }); }}
            className="absolute top-2 right-5 z-10 bg-bg/85">
            {showPreview ? <EditIcon className="size-4" /> : <EyeIcon className="size-4" />}
          </IconOnlyButton>
        )}
        {showPreview && <Preview kind={preview!} path={session.source.path} text={previewText} />}
        {!showPreview && <div ref={box} className="absolute inset-0" />}
      </div>
    </div>
  );
}

function Preview({ kind, path, text }: { kind: "markdown" | "csv"; path: string; text: string }) {
  if (kind === "markdown") {
    return <div className="size-full overflow-auto px-8 py-6 text-body text-text"><div className="mx-auto max-w-3xl"><Markdown text={text} /></div></div>;
  }
  const table = parseCsv(text, delimiterFor(path, text.slice(0, text.indexOf("\n") >>> 0)));
  const [head, ...rows] = table.rows;
  return (
    <div className="size-full overflow-auto p-4">
      <table className="border-collapse font-mono text-body">
        {head && <thead><tr>{head.map((c, i) => <th key={i} className="sticky top-0 border border-border bg-bar px-2.5 py-1.5 text-left font-semibold whitespace-nowrap text-bright">{c}</th>)}</tr></thead>}
        <tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border border-border px-2.5 py-1 whitespace-pre text-text">{c}</td>)}</tr>)}
        </tbody>
      </table>
      {table.more > 0 && <p className="mt-2 text-body text-muted">{table.more} more rows aren't shown.</p>}
    </div>
  );
}
