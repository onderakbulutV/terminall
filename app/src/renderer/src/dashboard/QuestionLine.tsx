import { agentShort } from "@shared/agents";
import type { SessionDetails, SessionQuestion } from "@shared/dashboard";
import { openAnswer } from "../sheets/openViews";

/** "? Claude is asking: …" in the Details panel, with the way to answer it. */
export function QuestionLine({ agent, question: q }: { agent: SessionDetails["agent"]; question: SessionQuestion }) {
  const who = agentShort(agent);
  return (
    <p>
      <b className="text-orange">? {who} is asking: </b>
      <span className="text-orange">{q.prompt}</span>
      <span className="text-muted">  ({q.choices} choices · </span>
      {q.answerable ? (
        <button type="button" onClick={() => void openAnswer()} title="Answer it (q)"
          className="cursor-pointer text-accent underline-offset-2 hover:underline">q: answer</button>
      ) : (
        <span className="text-muted">answer it in its window: /focus</span>
      )}
      <span className="text-muted">)</span>
    </p>
  );
}
