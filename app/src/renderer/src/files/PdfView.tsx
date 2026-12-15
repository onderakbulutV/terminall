import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "../components/Button";

const MAX_PAGES = 300;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

async function openPdf(base64: string): Promise<PDFDocumentLoadingTask> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return pdfjs.getDocument({ data: bytes });
}

export function PdfView({ data }: { data: string }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(2);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    const loading = openPdf(data);
    loading.then((task) => task.promise).then((d) => { if (current) setDoc(d); }, () => { if (current) setError("This PDF couldn't be read."); });
    return () => {
      current = false;
      void loading.then((task) => task.destroy()).catch(() => {});
    };
  }, [data]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (error) return <p className="p-6 text-body text-muted">{error}</p>;
  const pages = doc ? Math.min(doc.numPages, MAX_PAGES) : 0;
  const pageWidth = Math.max(200, Math.min(width - 48, 900) * ZOOMS[zoom]);
  return (
    <div className="flex size-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-1.5 text-body text-muted">
        <span className="flex-1">{doc ? `${doc.numPages} ${doc.numPages === 1 ? "page" : "pages"}` : "Reading the PDF…"}</span>
        <Button variant="ghost" size="sm" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} aria-label="Zoom out">−</Button>
        <span className="w-12 text-center">{Math.round(ZOOMS[zoom] * 100)}%</span>
        <Button variant="ghost" size="sm" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} aria-label="Zoom in">+</Button>
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-auto bg-bar py-6">
        {doc && width > 0 && Array.from({ length: pages }, (_, i) => <Page key={i} doc={doc} number={i + 1} width={pageWidth} />)}
        {doc && doc.numPages > MAX_PAGES && <p className="text-center text-body text-muted">The first {MAX_PAGES} pages are shown.</p>}
      </div>
    </div>
  );
}

// A page is drawn when it scrolls near the view, so a long PDF opens quickly.
function Page({ doc, number, width }: { doc: PDFDocumentProxy; number: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(number <= 2);
  const [height, setHeight] = useState(width * 1.294);

  useEffect(() => {
    const el = canvas.current;
    if (!el || near) return;
    const observer = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setNear(true); }, { rootMargin: "800px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    void doc.getPage(number).then((page) => {
      if (cancelled || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      const scale = width / base.width;
      const ratio = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: scale * ratio });
      const el = canvas.current;
      el.width = Math.floor(viewport.width);
      el.height = Math.floor(viewport.height);
      setHeight(viewport.height / ratio);
      const render = page.render({ canvas: el, viewport });
      task = render;
      render.promise.catch(() => {});
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, doc, number, width]);

  return (
    <canvas ref={canvas} aria-label={`Page ${number}`} style={{ width, height }}
      className="mx-auto mb-4 block rounded-sm bg-white shadow-lg shadow-black/30" />
  );
}
