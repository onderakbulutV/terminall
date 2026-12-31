import { useRef } from "react";
import { buttonClass } from "../components/Button";
import { Modal } from "../components/Modal";
import { useConfirm } from "./confirm";

/** The window's confirmation dialog; where going ahead removes something, Cancel has the focus. */
export function ConfirmDialog() {
  const request = useConfirm((s) => s.request);
  const go = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  if (!request) return null;
  return (
    <Modal key={request.title + request.body} role="alertdialog" labelledBy="confirm-title" describedBy="confirm-body"
      onClose={() => request.answer("cancel")} initialFocus={request.danger ? cancel : go} className="w-[420px] p-5">
      <h2 id="confirm-title" className="text-title font-semibold text-bright">{request.title}</h2>
      <p id="confirm-body" className="mt-2 text-body text-text">{request.body}</p>
      {request.code && <pre className="mt-3 max-h-60 overflow-auto rounded-lg bg-bar p-3 font-mono text-body whitespace-pre-wrap text-text">{request.code}</pre>}
      <div className="mt-5 flex justify-end gap-2">
        {request.other && (
          <button type="button" onClick={() => request.answer("other")} className={buttonClass("secondary", "md", "mr-auto")}>{request.other}</button>
        )}
        <button ref={cancel} type="button" onClick={() => request.answer("cancel")} className={buttonClass("secondary")}>Cancel</button>
        <button ref={go} type="button" onClick={() => request.answer("confirm")}
          className={buttonClass(request.danger ? "danger" : "primary")}>{request.confirm}</button>
      </div>
    </Modal>
  );
}
