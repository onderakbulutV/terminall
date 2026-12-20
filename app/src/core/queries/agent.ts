// General Agent Chat's queries: the agent sheet's view (polled while it is open), an agent's plan in full, and the
// models each agent's CLI lists.
import type { QueryArgs, QueryResult } from "@shared/queries";
import type { AgentService } from "../agent/agentService";

/** What the agent queries read (absent where the chat isn't running). */
export interface AgentQueryContext {
  agent?: AgentService;
}

function agentOf(ctx: AgentQueryContext): AgentService {
  if (!ctx.agent) throw new Error("General Agent Chat isn't available here.");
  return ctx.agent;
}

export const agentHandlers = {
  agentView: (_args: QueryArgs<"agentView">, ctx: AgentQueryContext): QueryResult<"agentView"> => agentOf(ctx).view(),
  agentPlan: ({ id }: QueryArgs<"agentPlan">, ctx: AgentQueryContext): QueryResult<"agentPlan"> =>
    agentOf(ctx).agents.planText(typeof id === "string" ? id : ""),
  /** False where the chat isn't running: nothing of it can be typing then. */
  agentBusy: ({ sid }: QueryArgs<"agentBusy">, ctx: AgentQueryContext): QueryResult<"agentBusy"> =>
    ({ busy: Boolean(ctx.agent?.enabled && ctx.agent.chat.busyWith(typeof sid === "string" ? sid : "")) }),
  agentModels: (_args: QueryArgs<"agentModels">, ctx: AgentQueryContext): Promise<QueryResult<"agentModels">> => agentOf(ctx).models(),
};
