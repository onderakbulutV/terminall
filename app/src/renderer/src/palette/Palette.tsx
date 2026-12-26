import { useEffect, useMemo, useRef, useState } from "react";
import { SearchIcon } from "../components/icons";
import { shownFolder } from "../panes/shownPlace";
import { usePalette } from "../store/palette";
import { arrange, type PaletteRow } from "./arrange";
import { SEARCH_LABEL, type PaletteItem } from "./item";
import { paletteItems } from "./items";
import { fileItems } from "./openItems";
import { PaletteIcon } from "./PaletteIcon";
import { useFoundFiles } from "./useFoundFiles";

const LIST = "palette-list";
const rowId = (at: number) => `palette-row-${at}`;

/** ⌘K: type to find a file, a chat, a session, a place or an action; ↑/↓ choose, Enter runs, Esc closes. */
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
  const near = useMemo(() => shownFolder() ?? "", []);
  const files = useFoundFiles(query, near);
  const blocks = useMemo(() => arrange(query, items, fileItems(files)), [query, items, files]);
  const rows = blocks.flatMap((b) => b.rows);
  const chosen = Math.max(0, Math.min(active, rows.length - 1));      // files that arrive later can shorten the list
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };
  const choose = (at: number) => {
    setActive(at);
    document.getElementById(rowId(at))?.scrollIntoView({ block: "nearest" });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") choose(Math.min(chosen + 1, rows.length - 1));
    else if (e.key === "ArrowUp") choose(Math.max(chosen - 1, 0));
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) run(rows[chosen]?.item);
    else return;
    e.preventDefault();
  };

  let at = 0;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 pt-24" onMouseDown={onClose}>
      <div role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()}
        className="mx-auto w-[min(640px,90vw)] overflow-hidden rounded-xl border border-border-focus bg-panel shadow-2xl">
        <label className="ring-on-box flex items-center gap-3 border-b border-border px-4 text-muted">
          <SearchIcon className="size-4 shrink-0" />
          <input ref={input} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} spellCheck={false}
            role="combobox" aria-expanded aria-controls={LIST} aria-activedescendant={rows.length ? rowId(chosen) : undefined}
            aria-label={SEARCH_LABEL} placeholder={SEARCH_LABEL}
            className="h-12 min-w-0 flex-1 bg-transparent text-title text-bright outline-none placeholder:text-faint" />
        </label>
        <div id={LIST} role="listbox" aria-label="Results" className="max-h-[min(28rem,60vh)] overflow-y-auto pb-1.5">
          {blocks.map((block) => (
            <div key={block.title} role="group" aria-label={block.title}>
              <p className="px-4 pt-3 pb-1 text-body font-semibold text-faint">{block.title}</p>
              {block.rows.map((row) => {
                const place = at++;
                return <Row key={row.item.id} id={rowId(place)} row={row} on={place === chosen} onPoint={() => setActive(place)} onRun={() => run(row.item)} />;
              })}
            </div>
          ))}
          {!rows.length && <p className="px-4 pt-3 pb-2 text-body text-muted">Nothing matches.</p>}
        </div>
      </div>
    </div>
  );
}

function Row({ id, row: { item, positions }, on, onPoint, onRun }: { id: string; row: PaletteRow; on: boolean; onPoint(): void; onRun(): void }) {
  return (
    <div id={id} role="option" aria-selected={on} onMouseMove={onPoint} onClick={onRun}
      className={`mx-1.5 flex h-9 cursor-pointer items-center gap-3 rounded-md px-2.5 text-body ${on ? "bg-accent/15" : ""}`}>
      <PaletteIcon name={item.icon} />
      <span className="max-w-[60%] shrink-0 truncate text-bright"><Highlight text={item.label} positions={positions} /></span>
      <span className="min-w-0 flex-1 truncate text-muted">{item.sub}</span>
      {item.shortcut && <kbd className="shrink-0 font-sans text-faint">{item.shortcut}</kbd>}
    </div>
  );
}

function Highlight({ text, positions }: { text: string; positions: number[] }) {
  const hit = new Set(positions);
  return <>{[...text].map((ch, i) => (hit.has(i) ? <b key={i} className="text-accent">{ch}</b> : ch))}</>;
}
