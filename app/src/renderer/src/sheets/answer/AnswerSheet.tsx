import { useEffect, useRef } from "react";
import { notify } from "../../store/toasts";
import type { SheetProps } from "../registry";
import { useQuery } from "../useQuery";
import { QuestionForm } from "./QuestionForm";

const ASK_AGAIN_MS = 1000;

/** The question a session shows on its screen, asked again every second: a new question redraws the view, and
 *  the view closes once the session stops asking. */
export function AnswerSheet({ args, close }: SheetProps) {
  const sid = String(args.sid ?? "");
  const loaded = useQuery("question", { sid }, ASK_AGAIN_MS);
  const answered = useRef(false);
  const asked = loaded.state === "ready" ? loaded.value : null;

  useEffect(() => {
    if (!asked || asked.asking) return;
    if (!answered.current) notify(asked.reason, "information", 4);
    close();
  }, [asked, close]);

  if (loaded.state === "loading") return <p className="p-4 text-xs text-muted">Loading…</p>;
  if (loaded.state === "error") return <p className="p-4 text-xs text-err">{loaded.error}</p>;
  if (!asked?.asking) return null;
  return <QuestionForm key={asked.view.fingerprint} sid={sid} view={asked.view} onAnswered={() => { answered.current = true; }} />;
}
