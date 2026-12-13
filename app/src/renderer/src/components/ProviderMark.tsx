// Each coding agent's mark, from the same icon library as every other icon: Claude's in its orange, OpenAI's
// (for Codex) in the text colour.
import { IconBrandClaude, IconBrandOpenai } from "@tabler/icons-react";

const CLAUDE_ORANGE = "#d97757";

export function ClaudeMark({ className = "size-3.5" }: { className?: string }) {
  return <IconBrandClaude className={className} stroke={1.75} color={CLAUDE_ORANGE} aria-hidden />;
}

export function CodexMark({ className = "size-3.5" }: { className?: string }) {
  return <IconBrandOpenai className={className} stroke={1.75} aria-hidden />;
}

export function AgentMark({ agent, className }: { agent: "claude" | "codex"; className?: string }) {
  return agent === "codex" ? <CodexMark className={className} /> : <ClaudeMark className={className} />;
}
