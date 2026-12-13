import { useEffect, useRef } from "react";
import { useConfirm } from "./confirm";

/** The window's confirmation dialog: a question, Cancel and the button that goes ahead (focused). Esc cancels. */
export function ConfirmDialog() {
  const request = useConfirm((s) => s.request);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!request) return;
    go.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") request.answer(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [request]);
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && request.answer(false)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body"
        className="w-[420px] rounded-xl border border-border-focus bg-panel p-5 shadow-2xl">
        <h2 id="confirm-title" className="text-title font-semibold text-bright">{request.title}</h2>
        <p id="confirm-body" className="mt-2 text-body text-text">{request.body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => request.answer(false)}
            className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-body text-text hover:bg-row-hover">Cancel</button>
          <button ref={go} type="button" onClick={() => request.answer(true)}
            className="cursor-pointer rounded-md bg-accent px-3 py-1.5 text-body font-medium text-bg hover:brightness-110">{request.confirm}</button>
        </div>
      </div>
    </div>
  );
}
