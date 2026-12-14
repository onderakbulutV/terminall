// The branch picker's list, without DOM: the branches matching what is typed (local ones first, the current one
// marked, then origin's not checked out yet), and creating a branch: "Create new branch…" when nothing is typed, or
// "Create branch “name”" when what is typed is a new, valid name.
import { isBranchName, type BranchList } from "@shared/git";
import { rank } from "../palette/fuzzy";

export type PickerItem =
  | { kind: "create"; name: string; label: string }
  | { kind: "ask-name"; label: string }
  | { kind: "local" | "remote"; name: string; label: string; current: boolean; positions: number[] };

export { isBranchName };

export function pickerItems(list: BranchList, query: string): PickerItem[] {
  const typed = query.trim();
  const all = [
    ...list.local.map((name) => ({ kind: "local" as const, name, label: name, current: name === list.current })),
    ...list.remote.map((name) => ({ kind: "remote" as const, name, label: `origin/${name}`, current: false })),
  ];
  const matched = typed
    ? rank(typed, all, (b) => b.label, () => []).map(({ item, positions }) => ({ ...item, positions }))
    : all.map((b) => ({ ...b, positions: [] }));
  const exists = all.some((b) => b.name === typed);
  const create: PickerItem[] = !typed
    ? [{ kind: "ask-name", label: "Create new branch…" }]
    : !exists && isBranchName(typed) ? [{ kind: "create", name: typed, label: `Create branch “${typed}”` }] : [];
  return [...create, ...matched];
}
