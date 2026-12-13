import { useComposer, type ComposerMode } from "../store/composer";

const MODES: [ComposerMode, string][] = [["session", "Write to session"], ["command", "Terminall command"]];

/** The message field's two modes; ←/→ moves between them. */
export function ModeTabs() {
  const mode = useComposer((s) => s.mode);
  const setMode = useComposer((s) => s.setMode);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setMode(mode === "session" ? "command" : "session", false);
  };
  return (
    <div role="tablist" aria-label="Message field mode" className="mb-1.5 flex gap-1 text-[11px]">
      {MODES.map(([m, label]) => (
        <button key={m} type="button" role="tab" aria-selected={mode === m} tabIndex={mode === m ? 0 : -1}
          onClick={() => setMode(m)} onKeyDown={onKey}
          className={`cursor-pointer rounded px-2 py-0.5 ${mode === m ? "bg-accent/15 text-bright" : "text-muted hover:text-bright"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
