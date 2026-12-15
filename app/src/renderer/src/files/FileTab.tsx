import { useEffect, useRef, useState } from "react";
import type { FileContent } from "@shared/files";
import { Button, IconOnlyButton } from "../components/Button";
import { CloseIcon, MinusIcon, PlusIcon, ViewIcon } from "../components/icons";
import { Markdown } from "../components/Markdown";
import { closeTab } from "../components/TabStrip";
import { tabDragSource } from "../panes/tabDrag";
import type { Tab } from "../store/tabs";
import { delimiterFor, parseCsv } from "./csv";
import { PdfView, ZOOMS } from "./PdfView";
import { fileName, previewOf } from "./fileKinds";
import { fileSessions, useFileStates, type FileSession } from "./fileSessions";

const sizeText = (n: number) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function FileTab({ tab, active }: { tab: Tab; active: boolean }) {
  const ref = tab.file!;
  // Kept in state: the compiler would otherwise keep the first render's answer from outside React.
  const [session, setSession] = useState<FileSession | undefined>(() => fileSessions.get(tab.id));
  const [content, setContent] = useState<FileContent | null>(() => (session ? { kind: "text", text: "", version: "", eol: "\n", size: 0 } : null));
  const [previewText, setPreviewText] = useState(() => session?.text ?? "");
  const state = useFileStates((s) => s.files[tab.id]);
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(2);
  const [pages, setPages] = useState(0);
  const preview = previewOf(ref.path);
  const showPreview = !!preview && !!state?.preview;

  useEffect(() => {
    if (fileSessions.get(tab.id)) return;
    let current = true;
    void window.terminall.queries.query("fileRead", ref).then((r) => {
      if (!current) return;
      const read: FileContent = r.ok ? r.result : { kind: "error", error: r.error };
      if (read.kind === "text") setSession(fileSessions.open(tab.id, ref, read));
      setContent(read);
    });
    return () => {
      current = false;
    };
  }, [tab.id]);

  useEffect(() => {
    if (!session || !box.current || showPreview) return;
    session.mount(box.current);
    if (active) session.view.focus();
  }, [session, showPreview, active]);

  useEffect(() => {
    if (active) void session?.refresh();
  }, [active, session]);

  return (
    <div hidden={!active} className="absolute inset-0 flex flex-col bg-bg">
      <header {...tabDragSource(tab.id, tab.name)} className="flex h-10 shrink-0 cursor-grab items-center gap-2.5 border-b border-border pr-2 pl-4 active:cursor-grabbing">
        <ViewIcon className="size-4 shrink-0 text-muted" />
        <span className="shrink-0 text-title text-bright">{fileName(ref.path)}</span>
        {state?.dirty && <span aria-label="Unsaved changes" title="Unsaved changes" className="size-2 shrink-0 rounded-full bg-accent" />}
        <span className="min-w-0 truncate text-body text-muted" title={`${ref.root}/${ref.path}`}>{ref.path}</span>
        <span className="flex-1" />
        {content?.kind === "pdf" && (
          <span className="flex shrink-0 items-center gap-1 text-body text-muted">
            {pages > 0 && <span className="mr-2">{pages === 1 ? "1 page" : `${pages} pages`}</span>}
            <IconOnlyButton label="Zoom out" size="sm" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><MinusIcon className="size-4" /></IconOnlyButton>
            <span className="w-11 text-center tabular-nums">{Math.round(ZOOMS[zoom] * 100)}%</span>
            <IconOnlyButton label="Zoom in" size="sm" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><PlusIcon className="size-4" /></IconOnlyButton>
          </span>
        )}
        {session && preview && (
          <Button variant="ghost" size="sm" aria-pressed={showPreview}
            onClick={() => { setPreviewText(session.text); useFileStates.getState().patch(tab.id, { preview: !showPreview }); }}>
            {showPreview ? "Edit" : "Preview"}
          </Button>
        )}
        {session && (
          <Button variant="secondary" size="sm" disabled={!state?.dirty || state?.saving} onClick={() => void session.save(false)} title="Save (⌘S)">
            {state?.saving ? "Saving…" : "Save"}
          </Button>
        )}
        <IconOnlyButton label="Close the file (⌘W)" size="sm" onClick={() => void closeTab(tab)}>
          <CloseIcon className="size-4" />
        </IconOnlyButton>
      </header>
      {state?.stale && session && (
        <div className="flex shrink-0 items-center gap-3 border-b border-warn/40 bg-warn/10 px-4 py-2 text-body">
          <span className="min-w-0 flex-1 text-text">This file changed on disk while you were editing it.</span>
          <Button variant="secondary" size="sm" onClick={() => void session.reload()}>Load the new version</Button>
          <Button variant="ghost" size="sm" onClick={() => useFileStates.getState().patch(tab.id, { stale: false })}>Keep mine</Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {!content && <p className="p-6 text-body text-muted">Reading the file…</p>}
        {content?.kind === "error" && <p className="p-6 text-body text-muted">{content.error}</p>}
        {content?.kind === "other" && <p className="p-6 text-body text-muted">{content.why} ({sizeText(content.size)})</p>}
        {content?.kind === "image" && (
          <div className="grid size-full place-items-center overflow-auto p-6">
            <img src={content.dataUrl} alt={fileName(ref.path)} className="max-h-full max-w-full object-contain" />
          </div>
        )}
        {content?.kind === "pdf" && <div className="absolute inset-0"><PdfView data={content.data} zoom={zoom} onPages={setPages} /></div>}
        {session && showPreview && <Preview kind={preview!} path={ref.path} text={previewText} />}
        {session && !showPreview && <div ref={box} className="absolute inset-0" />}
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
