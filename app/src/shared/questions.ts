// A question a session shows on its screen, as the answer view gets it (the "question" query), and answering it
// (window -> main process, which writes the keys to the session's terminal).

export interface QuestionRowView {
  title: string;
  detail: string;
  text: boolean;        // the row takes text
  available: boolean;   // terminALL can pick it
  note: string;         // why it can't
}

export interface QuestionView {
  title: string;
  agent: string;
  kind: string;
  context: string[];
  rows: QuestionRowView[];
  cursor: number;
  fingerprint: string;  // the page answers by fingerprint, so an answer can't land on a question that replaced it
}

/** The question on a session's screen, or why there is none to answer. */
export type AskedQuestion = { asking: true; view: QuestionView } | { asking: false; reason: string };

/** An answer the window sends: which choice of which question (by its fingerprint), with the row's text. */
export interface AnswerRequest {
  sid: string;
  fingerprint: string;
  row: number;
  text: string;
}

export type AnswerSeverity = "information" | "warning" | "error";

/** What came of an answer, for a toast: sent (ok) or refused, and what to tell the user. */
export interface AnswerOutcome {
  ok: boolean;
  message: string;
  severity: AnswerSeverity;
}

/** The keys that answer, checked against a fresh read of the screen: the main process writes `input` to the
 *  session's terminal. Or why nothing is to be sent. */
export type PreparedAnswer = { ok: true; terminal: string; input: string; name: string } | { ok: false; outcome: AnswerOutcome };

export const AnswerChannel = "answers:send";

export interface AnswerApi {
  answer(request: AnswerRequest): Promise<AnswerOutcome>;
}
