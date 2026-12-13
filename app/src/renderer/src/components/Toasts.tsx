import type { ReactNode } from "react";
import type { Tone } from "../feedback/notice";
import { useToasts } from "../store/toasts";
import { CheckIcon, CloseIcon, InfoIcon, WarningIcon } from "./icons";

const LOOK: Record<Tone, { bar: string; icon: ReactNode }> = {
  info: { bar: "border-l-accent", icon: <InfoIcon className="size-4 text-accent" /> },
  success: { bar: "border-l-ok", icon: <CheckIcon className="size-4 text-ok" /> },
  warning: { bar: "border-l-warn", icon: <WarningIcon className="size-4 text-warn" /> },
  error: { bar: "border-l-err", icon: <WarningIcon className="size-4 text-err" /> },
};

/** The messages in the top right corner, under the tabs and the headers of what they show (clear of the message
 *  fields at the bottom): an icon for their tone, a short title, and one line of detail when there is more. A click
 *  dismisses one. */
export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed top-28 right-4 z-40 flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <button key={t.id} type="button" onClick={() => dismiss(t.id)} title={t.detail ? `${t.title}\n${t.detail}` : t.title}
          role={t.tone === "error" ? "alert" : "status"}
          className={`group pointer-events-auto flex cursor-pointer items-start gap-2.5 rounded-lg border border-l-4 border-border bg-panel px-3 py-2.5 text-left shadow-lg ${LOOK[t.tone].bar}`}>
          <span className="mt-0.5 shrink-0">{LOOK[t.tone].icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-medium text-bright">{t.title}</span>
            {t.detail && <span className="mt-0.5 line-clamp-2 block text-body text-muted">{t.detail}</span>}
          </span>
          <CloseIcon className="mt-0.5 size-3.5 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
      ))}
    </div>
  );
}
