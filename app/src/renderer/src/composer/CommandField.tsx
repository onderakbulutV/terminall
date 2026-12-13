import { useRef, useState } from "react";
import type { Completion } from "@shared/commandBar";
import type { SessionRow } from "@shared/dashboard";
import { useComposer } from "../store/composer";
import { useDashboard } from "../store/dashboard";
import { notify } from "../store/toasts";
import { cancelClose } from "./cancelClose";
import { perform } from "./commandActions";
import { commandFieldText } from "./commandFieldText";
import { completionStep, cycle } from "./completion";
import { showNotices } from "./notices";
import { appTerminals } from "./terminalHands";
import { useFocusRequest } from "./useFocusRequest";

interface Menu {
  items: Completion[];
  active: number;
}

/** Terminall command: Enter runs the command (on the empty field, confirms a /close), Tab completes, Esc cancels. */
export function CommandField({ selected }: { selected: SessionRow | null }) {
  const text = useComposer((s) => s.command);
  const setText = useComposer((s) => s.setCommand);
  const home = useDashboard((s) => s.state?.home ?? "");
  const waiting = useComposer((s) => s.closeWaiting);
  const wording = commandFieldText(waiting, selected?.sid ?? null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useFocusRequest(field);

  const fill = (value: string) => {
    setText(value);
    setMenu(null);
  };

  const run = async () => {
    if (menu) {
      fill(menu.items[menu.active].value);
      return;
    }
    const sid = selected?.sid ?? null;                  // taken before the call: a later selection changes nothing
    const sent = text;
    setText("");
    try {
      const reply = await window.terminall.commandBar.run(sent, sid);
      useComposer.getState().setCloseWaiting(reply.pending);
      showNotices(perform(reply.action, appTerminals, home));
    } catch (e) {
      notify(`The command couldn't run: ${e instanceof Error ? e.message : String(e)}`, "error", 6);
    }
  };

  const complete = async () => {
    if (menu) {
      setMenu({ ...menu, active: cycle(menu.active, 1, menu.items.length) });
      return;
    }
    const current = text;
    const items = await window.terminall.commandBar.complete(current, selected?.sid ?? null);
    if (useComposer.getState().command !== current) return;      // typed meanwhile: the list is stale
    const step = completionStep(items, current);
    if (step.fill !== undefined) setText(step.fill);
    setMenu(step.menu ? { items: step.menu, active: 0 } : null);
  };

  const cancel = async () => {
    if (menu) {
      setMenu(null);
      return;
    }
    field.current?.blur();
    await cancelClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") void run();
    else if (e.key === "Tab" && !e.shiftKey) void complete();
    else if (e.key === "Escape") void cancel();
    else if (menu && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setMenu({ ...menu, active: cycle(menu.active, e.key === "ArrowDown" ? 1 : -1, menu.items.length) });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <div className="relative flex items-center gap-2">
        {menu && <CompletionList menu={menu} onPick={(i) => fill(menu.items[i].value)} />}
        <input ref={field} type="text" value={text} spellCheck={false} autoComplete="off"
          onChange={(e) => { setText(e.target.value); setMenu(null); }} onKeyDown={onKey} onBlur={() => setMenu(null)}
          aria-label="Terminall command" placeholder={wording.placeholder}
          className="min-w-0 flex-1 rounded-md border border-border bg-bar px-2.5 py-1.5 font-mono text-xs text-bright outline-none placeholder:font-sans placeholder:text-faint focus:border-accent" />
        <button type="button" onClick={() => { field.current?.focus(); void run(); }}
          className="cursor-pointer rounded-md border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs text-bright hover:border-accent">
          {wording.action}
        </button>
      </div>
      {wording.note && <p className="mt-1 text-[11px] text-warn" aria-live="polite">{wording.note}</p>}
    </>
  );
}

/** The Tab completion list, above the field. */
function CompletionList({ menu, onPick }: { menu: Menu; onPick(index: number): void }) {
  return (
    <div className="absolute bottom-full left-0 z-20 mb-1 w-[min(460px,100%)] rounded-md border border-border-focus bg-panel shadow-xl">
      <p className="border-b border-border px-2.5 py-1 text-[11px] text-faint">
        {menu.items.length} matches · ↑/↓ · Enter: pick · Esc: close
      </p>
      <ul role="listbox" className="max-h-48 overflow-y-auto py-1">
        {menu.items.map((item, i) => (
          <li key={item.value} role="option" aria-selected={i === menu.active}
            onMouseDown={(e) => { e.preventDefault(); onPick(i); }}
            className={`cursor-pointer px-2.5 py-0.5 font-mono text-xs ${i === menu.active ? "bg-accent/15 text-bright" : "text-text"}`}>
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
