import { useEffect, useMemo, useRef, useState } from "react";
import { usePalette } from "../store/palette";
import { rank } from "./fuzzy";
import { paletteItems, type PaletteItem } from "./items";

/** ⌘K: type to find a view, an action, a session or a terminal; ↑/↓ choose, Enter runs, Esc closes. */
export function Palette() {
  const open = usePalette((s) => s.open);
  const hide = usePalette((s) => s.hide);
  if (!open) return null;
  return <PaletteBox onClose={hide} />;
}

function PaletteBox({ onClose }: { onClose(): void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const items = useMemo(paletteItems, []);
  const ranked = rank(query, items, (i) => i.label, (i) => [i.sub, i.kind]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setActive(0), [query]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, ranked.length - 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) run(ranked[active]?.item);
    else return;
    e.preventDefault();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 pt-24" onMouseDown={onClose}>
      <div role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()}
        className="mx-auto w-[min(640px,90vw)] overflow-hidden rounded-xl border border-border-focus bg-panel shadow-2xl">
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey}
          aria-label="Search sessions, terminals and actions" placeholder="Search sessions, terminals and actions"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-sm text-bright outline-none placeholder:text-faint" />
        <ul role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
          {ranked.map(({ item, positions }, i) => (
            <li key={`${item.kind}-${item.label}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onClick={() => run(item)}
              className={`flex cursor-pointer items-baseline gap-3 px-4 py-1.5 text-body ${i === active ? "bg-accent/15" : ""}`}>
              <span className="w-16 shrink-0 text-faint">{item.kind}</span>
              <span className="shrink-0 text-bright"><Highlight text={item.label} positions={positions} /></span>
              <span className="min-w-0 truncate text-muted">{item.sub}</span>
              {item.shortcut && <kbd className="ml-auto shrink-0 text-faint">{item.shortcut}</kbd>}
            </li>
          ))}
          {!ranked.length && <li className="px-4 py-2 text-body text-muted">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}

function Highlight({ text, positions }: { text: string; positions: number[] }) {
  const hit = new Set(positions);
  return <>{[...text].map((ch, i) => (hit.has(i) ? <b key={i} className="text-accent">{ch}</b> : ch))}</>;
}
