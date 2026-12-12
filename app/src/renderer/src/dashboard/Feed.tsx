import type { FeedLine } from "@shared/dashboard";
import { oneLine } from "@shared/format";
import { clockSeconds } from "./present";

const STATUS_TEXT: Record<string, string> = { open: "text-blue", start: "text-ok", done: "text-ok", close: "text-faint" };

/** Every tool call, prompt and status change, newest first. */
export function Feed({ lines, filtered, onClear }: { lines: FeedLine[]; filtered: string | null; onClear(): void }) {
  return (
    <section aria-label="Live feed" className="flex min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5 text-xs">
        <span className="font-medium text-bright">Live feed{filtered ? ` · ${filtered}` : ""}</span>
        {filtered && (
          <button type="button" onClick={onClear} className="cursor-pointer text-muted hover:text-bright">Show all</button>
        )}
      </header>
      <ol className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-1 font-mono text-xs">
        {lines.map((line, i) => <Line key={`${line.ts}-${line.sid}-${i}`} line={line} />)}
        {!lines.length && <li className="py-2 text-muted">Nothing in the last three hours.</li>}
      </ol>
    </section>
  );
}

function Line({ line }: { line: FeedLine }) {
  const what = line.kind === "tool" ? (
    <>
      <span className={line.error ? "text-err" : "text-accent"}>{line.tool}</span>{" "}
      <span className={line.error ? "text-err" : "text-text"}>{line.text}</span>
      {line.running && <span className="text-faint"> …</span>}
    </>
  ) : line.kind === "prompt" ? (
    <span className="text-bright">“{line.text}”</span>
  ) : (
    <span className={STATUS_TEXT[line.kind]}>{line.text}</span>
  );
  return (
    <li className="flex gap-2 py-0.5 leading-5">
      <span className="shrink-0 text-faint">{clockSeconds(line.ts)}</span>
      <span className="shrink-0 font-semibold" style={{ color: line.color }} title={line.name}>
        {line.agent ? "⤷ " : ""}{oneLine(line.name, 18)}
      </span>
      <span className="min-w-0 truncate" title={line.text}>{what}</span>
    </li>
  );
}
