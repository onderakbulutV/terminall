import { useEffect, useState } from "react";
import type { FileContent } from "@shared/files";
import { IconOnlyButton } from "../components/Button";
import { MinusIcon, PlusIcon } from "../components/icons";
import type { Tab } from "../store/tabs";
import { PdfView, ZOOMS } from "./PdfView";
import { fileName } from "./fileKinds";
import { fileSessions, workspaceFile, type FileSession } from "./fileSessions";
import { TextEditor } from "./TextEditor";

const sizeText = (n: number) => (n < 1024 ? `${n} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function FileTab({ tab, active }: { tab: Tab; active: boolean }) {
  const ref = tab.file!;
  // Kept in state: the compiler would otherwise keep the first render's answer from outside React.
  const [session, setSession] = useState<FileSession | undefined>(() => fileSessions.get(tab.id));
  const [content, setContent] = useState<FileContent | null>(() => (session ? { kind: "text", text: "", version: "", eol: "\n", size: 0 } : null));
  const [zoom, setZoom] = useState(2);
  const [pages, setPages] = useState(0);

  useEffect(() => {
    if (fileSessions.get(tab.id)) return;
    let current = true;
    void window.terminall.queries.query("fileRead", ref).then((r) => {
      if (!current) return;
      const read: FileContent = r.ok ? r.result : { kind: "error", error: r.error };
      if (read.kind === "text") setSession(fileSessions.open(tab.id, workspaceFile(ref), read));
      setContent(read);
    });
    return () => {
      current = false;
    };
  }, [tab.id]);

  useEffect(() => {
    if (active) void session?.refresh();
  }, [active, session]);

  return (
    <div hidden={!active} className="absolute inset-0 flex flex-col bg-bg">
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
        {content?.kind === "pdf" && (
          <div className="absolute right-7 bottom-4 z-10 flex items-center gap-1 rounded-lg border border-border bg-bar/95 px-1 text-body text-muted shadow-lg shadow-black/30">
            {pages > 0 && <span className="px-2">{pages === 1 ? "1 page" : `${pages} pages`}</span>}
            <IconOnlyButton label="Zoom out" size="sm" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><MinusIcon className="size-4" /></IconOnlyButton>
            <span className="w-11 text-center tabular-nums">{Math.round(ZOOMS[zoom] * 100)}%</span>
            <IconOnlyButton label="Zoom in" size="sm" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><PlusIcon className="size-4" /></IconOnlyButton>
          </div>
        )}
        {session && <TextEditor session={session} active={active} />}
      </div>
    </div>
  );
}
