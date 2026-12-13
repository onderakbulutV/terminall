import type { FeedLine } from "@shared/dashboard";
import { oneLine } from "@shared/format";
import { feedHeading, sentLine } from "./feedPresent";
import { clockSeconds } from "./present";
import { BoltIcon, SubagentIcon } from "../components/icons";

const STATUS_TEXT: Record<string, string> = { open: "text-blue", start: "text-ok", done: "text-ok", close: "text-faint" };

interface Props {
  lines: FeedLine[];
  /** Every session's lines, or only the selected session's. */
  all: boolean;
  now: number;
  onToggle(): void;
}

/** Every tool call, prompt and status change, and what terminALL typed or answered, newest first. */
export function Feed({ lines, all, now, onToggle }: Props) {
  const { title, recent, empty } = feedHeading(lines, all, now);
  return (
    <section aria-label="Live feed" className="flex min-h-0 flex-col">
      <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5 text-xs">
        <span className="flex items-center gap-2 font-medium text-bright">
          {title}
          <span className="flex items-center gap-0.5 font-normal text-muted" title="Lines in the last minute">
            <BoltIcon className="size-3" />last 1m: {recent}
          </span>
        </span>
        <button type="button" onClick={onToggle} title="f" className="cursor-pointer rounded px-1.5 text-muted hover:bg-row-hover hover:text-bright">
          {all ? "Only selected" : "All"}
        </button>
      </header>
      <ol className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-1 font-mono text-xs">
        {lines.map((line, i) => <Line key={`${line.ts}-${line.sid}-${i}`} line={line} />)}
        {!lines.length && <li className="py-2 text-muted">{empty}</li>}
      </ol>
    </section>
  );
}

function Line({ line }: { line: FeedLine }) {
  const sent = sentLine(line);
  if (sent) {
    return (
      <li className="flex gap-2 py-0.5 leading-5">
        <span className="shrink-0 text-faint">{clockSeconds(line.ts)}</span>
        <span className="shrink-0 font-semibold text-pink">terminALL</span>
        <span className="min-w-0 truncate" title={line.text}>
          <span className="font-semibold text-pink">{sent.icon} {sent.verb} ━▶ </span>
          <span className="font-semibold" style={{ color: line.color || undefined }}>{line.name}</span>
          {sent.text && <span className="text-text"> {sent.text}</span>}
        </span>
      </li>
    );
  }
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
        {line.agent && <SubagentIcon className="mr-0.5 inline size-3 align-[-2px]" />}{oneLine(line.name, 18)}
      </span>
      <span className="min-w-0 truncate" title={line.text}>{what}</span>
    </li>
  );
}
