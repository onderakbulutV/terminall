import { useEffect, useRef } from "react";
import { IconButton, INPUT } from "../ui";

/** An editable list (checks, limits): one field per item, a remove button on each, and an add button. */
export function ListEditor({ items, onChange, addLabel, placeholder, field }: {
  items: string[]; onChange(items: string[]): void; addLabel: string; placeholder: string; field?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  useEffect(() => {                                      // a new item gets the cursor
    if (!added.current) return;
    added.current = false;
    box.current?.querySelector<HTMLInputElement>("div:last-of-type input")?.focus();
  }, [items.length]);
  const what = addLabel.replace("Add a ", "");
  return (
    <div ref={box} data-field={field} className="flex flex-col gap-1">
      {items.map((value, i) => (
        <div key={i} className="flex items-center gap-1">
          <input type="text" value={value} maxLength={600} placeholder={placeholder} aria-label={`${what} ${i + 1}`}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} className={`${INPUT} flex-1`} />
          <IconButton name="close" label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <button type="button" onClick={() => { added.current = true; onChange([...items, ""]); }}
        className="w-fit cursor-pointer text-[11px] text-accent hover:underline">{addLabel}</button>
    </div>
  );
}
