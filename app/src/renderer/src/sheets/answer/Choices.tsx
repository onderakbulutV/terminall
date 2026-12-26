import type { QuestionRowView } from "@shared/questions";

interface Props {
  rows: QuestionRowView[];
  active: number;
  onPick(index: number): void;
}

/** A question's choices; one that terminALL can't pick is greyed out with the reason. */
export function Choices({ rows, active, onPick }: Props) {
  return (
    <ol className="flex flex-col gap-1">
      {rows.map((row, i) => (
        <li key={i} aria-selected={i === active}
          onClick={(e) => { if (e.detail <= 1) onPick(i); }}     // a double click must not arm and answer in one go
          className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm ${i === active ? "border-accent/60 bg-accent/12" : "border-border hover:bg-row-hover"} ${row.available ? "text-bright" : "text-faint"}`}>
          <span>{row.title}</span>
          {!row.available && <span className="ml-2 text-body text-faint">in its window (/focus): {row.note}</span>}
          {row.available && row.detail && <span className="ml-2 text-body text-muted">{row.detail}</span>}
          {row.available && row.text && <span className="ml-2 text-body text-accent">✎ with your text</span>}
        </li>
      ))}
    </ol>
  );
}
