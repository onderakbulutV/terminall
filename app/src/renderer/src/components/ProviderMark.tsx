// Each coding agent's mark, from the same icon library as every other icon: Claude's in its orange, the others in the
// text colour.
import { IconBrandClaude, IconBrandGrok, IconBrandOpenai, type TablerIcon } from "@tabler/icons-react";
import type { AgentId } from "@shared/agents";

const MARKS: Record<AgentId, { icon: TablerIcon; color?: string }> = {
  claude: { icon: IconBrandClaude, color: "#d97757" },
  codex: { icon: IconBrandOpenai },
  grok: { icon: IconBrandGrok },
};

export function AgentMark({ agent, className = "size-3.5" }: { agent: AgentId; className?: string }) {
  const { icon: Icon, color } = MARKS[agent];
  return <Icon className={className} stroke={1.75} color={color} aria-hidden />;
}
