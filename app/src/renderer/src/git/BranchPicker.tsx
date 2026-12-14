import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { succeed } from "../feedback/feedback";
import { useQuery } from "../sheets/useQuery";
import { gitAct } from "./act";
import { isBranchName, pickerItems, type PickerItem } from "./branchPickerLogic";

/** The repository whose branch is being picked (by its id in the Git panel, with its name), while the picker is open. */
export const useBranchPicker = create<{ repo: { id: string; name: string } | null; open(repo: { id: string; name: string }): void; close(): void }>()(
  (set) => ({ repo: null, open: (repo) => set({ repo }), close: () => set({ repo: null }) }),
);

/** Switching branch, opened from the branch in the status bar or in source control: type to find a branch, ↑/↓ choose,
 *  Enter switches to it (or creates the branch typed), Esc closes. */
export function BranchPicker() {
  const repo = useBranchPicker((s) => s.repo);
  if (!repo) return null;
  return <PickerBox key={repo.id} repo={repo} onClose={() => useBranchPicker.getState().close()} />;
}

function PickerBox({ repo, onClose }: { repo: { id: string; name: string }; onClose(): void }) {
  const loaded = useQuery("gitBranches", { repo: repo.id });
  const [query, setQuery] = useState("");
  const [naming, setNaming] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const items = naming || loaded.state !== "ready" ? [] : pickerItems(loaded.value, query);

  useEffect(() => input.current?.focus(), [naming]);
  useEffect(() => setActive(0), [query, naming]);

  const createBranch = async (name: string) => {
    onClose();
    if (await gitAct("gitBranch", { repo: repo.id, branch: name, create: true }, "Couldn't create the branch")) succeed(`Switched to ${name}`, `a new branch in ${repo.name}`);
  };
  const choose = async (item: PickerItem | undefined) => {
    if (!item) return;
    if (item.kind === "ask-name") { setNaming(true); setQuery(""); return; }
    if (item.kind === "create") { await createBranch(item.name); return; }
    if (item.current) { onClose(); return; }
    onClose();
    if (await gitAct("gitBranch", { repo: repo.id, branch: item.name, create: false }, `Couldn't switch to ${item.name}`)) succeed(`Switched to ${item.name}`, repo.name);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { if (naming) setNaming(false); else onClose(); }
    else if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, items.length - 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      if (naming) { if (isBranchName(query.trim())) void createBranch(query.trim()); }
      else void choose(items[active]);
    } else return;
    e.preventDefault();
  };

  const placeholder = naming ? `Name of the new branch in ${repo.name} (from the current commit)` : `Switch ${repo.name} to a branch, or create one`;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 pt-24" onMouseDown={onClose}>
      <div role="dialog" aria-label="Switch branch" onMouseDown={(e) => e.stopPropagation()}
        className="mx-auto w-[min(560px,90vw)] overflow-hidden rounded-xl border border-border-focus bg-panel shadow-2xl">
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey} aria-label={placeholder} placeholder={placeholder}
          className="w-full border-b border-border bg-transparent px-4 py-3 text-body text-bright outline-none placeholder:text-faint" />
        {naming ? (
          <p className="px-4 py-2.5 text-body text-muted">
            {query.trim() && !isBranchName(query.trim()) ? "Use letters, digits, -, _, . and /." : "Enter creates the branch and switches to it; your uncommitted changes come along."}
          </p>
        ) : (
          <ul role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
            {loaded.state === "loading" && <li className="px-4 py-2 text-body text-muted">Reading the branches…</li>}
            {loaded.state === "error" && <li className="px-4 py-2 text-body text-err">{loaded.error}</li>}
            {items.map((item, i) => (
              <li key={`${item.kind}:${item.label}`} role="option" aria-selected={i === active}
                onMouseEnter={() => setActive(i)} onClick={() => void choose(item)}
                className={`flex cursor-pointer items-baseline gap-3 px-4 py-1.5 text-body ${i === active ? "bg-accent/15" : ""}`}>
                {item.kind === "local" || item.kind === "remote" ? (
                  <>
                    <span className="min-w-0 flex-1 truncate text-bright"><Highlight text={item.label} positions={item.positions} /></span>
                    {item.current && <span className="shrink-0 text-faint">current</span>}
                    {item.kind === "remote" && <span className="shrink-0 text-faint">on origin</span>}
                  </>
                ) : <span className="text-accent">{item.label}</span>}
              </li>
            ))}
            {loaded.state === "ready" && !items.length && <li className="px-4 py-2 text-body text-muted">No branch matches, and that isn't a name a branch can have.</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

function Highlight({ text, positions }: { text: string; positions: number[] }) {
  const hit = new Set(positions);
  return <>{[...text].map((ch, i) => (hit.has(i) ? <b key={i} className="text-accent">{ch}</b> : ch))}</>;
}
