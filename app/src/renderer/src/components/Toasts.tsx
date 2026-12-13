import { useToasts, type Severity } from "../store/toasts";

const TONE: Record<Severity, string> = {
  information: "border-l-accent",
  warning: "border-l-warn",
  error: "border-l-err",
};

/** The messages in the top right corner, under the tabs and the headers of what they show (clear of the message fields at the bottom); a click
 *  dismisses one. */
export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed top-28 right-4 z-40 flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <button key={t.id} type="button" onClick={() => dismiss(t.id)} title="Dismiss"
          className={`pointer-events-auto cursor-pointer rounded-md border border-l-4 border-border bg-bar px-3 py-2 text-left text-xs whitespace-pre-line text-text shadow-lg ${TONE[t.severity]}`}>
          {t.message}
        </button>
      ))}
    </div>
  );
}
