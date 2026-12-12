import { useEffect } from "react";
import { useSheet } from "../store/sheet";
import { SHEETS } from "./registry";

/** The open view, over the dashboard; Esc or the close button closes it. */
export function Sheet() {
  const sheet = useSheet((s) => s.sheet);
  const close = useSheet((s) => s.close);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, close]);

  if (!sheet) return null;
  const definition = SHEETS[sheet.kind];
  if (!definition) return null;
  const View = definition.component;
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-bg/95">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-sm font-medium text-bright">{definition.title}</h2>
        <button type="button" onClick={close} title="Close (Esc)"
          className="cursor-pointer rounded-md px-2 py-0.5 text-xs text-muted hover:bg-row-hover hover:text-bright">
          Close
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <View args={sheet.args} close={close} />
      </div>
    </div>
  );
}
