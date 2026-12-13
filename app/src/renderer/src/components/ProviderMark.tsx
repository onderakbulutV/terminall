// A small mark for each coding agent, so a row or the status bar says at a glance whose it is.

/** Claude: an eight-pointed spark in its orange. */
export function ClaudeMark({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
      <g stroke="#d97757" strokeWidth="1.9" strokeLinecap="round">
        <path d="M8 1.6v4.1M8 10.3v4.1M1.6 8h4.1M10.3 8h4.1M3.5 3.5l2.9 2.9M9.6 9.6l2.9 2.9M3.5 12.5l2.9-2.9M9.6 6.4l2.9-2.9" />
      </g>
    </svg>
  );
}

/** Codex: a prompt in a rounded square, in the text colour. */
export function CodexMark({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.5" />
      <path d="M5 6l2.2 2L5 10M8.8 10.5h2.4" />
    </svg>
  );
}

export function AgentMark({ agent, className }: { agent: "claude" | "codex"; className?: string }) {
  return agent === "codex" ? <CodexMark className={className} /> : <ClaudeMark className={className} />;
}
