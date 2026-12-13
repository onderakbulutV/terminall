import { ipcMain } from "electron";
import { AnswerChannel, type AnswerOutcome, type AnswerRequest, type PreparedAnswer } from "@shared/questions";
import type { QueryKind, QueryReply } from "@shared/queries";
import { AnswerService, validRequest } from "./answers";

/** What answering needs from the rest of the main process. */
export interface AnswerIpcDeps {
  /** A dashboard query that reads the terminals' screens as they are now. */
  queryFresh(kind: QueryKind, args: unknown): Promise<QueryReply<QueryKind>>;
  write(terminal: string, data: string): void;
}

const failed = (error: string): AnswerOutcome => ({ ok: false, message: error, severity: "error" });

/** Lets the window answer a session's question, and only from the app's own page. */
export function registerAnswerIpc(deps: AnswerIpcDeps, isOwnPage: (url: string) => boolean): void {
  const service = new AnswerService({
    prepare: async (request: AnswerRequest) => {
      const reply = await deps.queryFresh("answerInput", request);
      return reply.ok ? (reply.result as PreparedAnswer) : { ok: false, outcome: failed(reply.error) };
    },
    write: deps.write,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    result: async (request: AnswerRequest) => {
      const reply = await deps.queryFresh("answerResult", request);
      return reply.ok ? (reply.result as AnswerOutcome) : failed(reply.error);
    },
  });
  ipcMain.handle(AnswerChannel, (event, request: unknown): Promise<AnswerOutcome> | AnswerOutcome => {
    if (!isOwnPage(event.senderFrame?.url ?? "")) return failed("Answers are only for terminALL's own window.");
    const valid = validRequest(request);
    return valid ? service.answer(valid) : failed("No such choice");
  });
}
