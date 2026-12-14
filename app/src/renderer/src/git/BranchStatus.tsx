import { useEffect } from "react";
import { BranchIcon } from "../components/icons";
import { useBranchPicker } from "./BranchPicker";
import { aheadBehind } from "./gitGroups";
import { useGitRound } from "./refresh";
import { useGitSelection } from "./selection";
import { useReloadable } from "./useReload";
import { pickRepo } from "./sourceControlLogic";

/** How often the status bar reads the branch again. */
const EVERY_MS = 15_000;

/** The status bar's branch: the branch of the repository source control shows, with how far it is from origin;
 *  clicking it opens the branch picker. Nothing shows outside a Git repository. */
export function BranchStatus() {
  const [loaded, reload] = useReloadable("gitRepos", {}, EVERY_MS);
  const round = useGitRound((s) => s.round);
  useEffect(() => { if (round) reload(); }, [round]);           // a switch or a commit made here shows at once
  const chosen = useGitSelection((s) => s.repo);
  const repos = loaded.state === "ready" ? loaded.value.repos : [];
  const repo = pickRepo(repos, chosen);
  if (!repo) return null;
  const distance = aheadBehind(repo);
  return (
    <button type="button" onClick={() => useBranchPicker.getState().open({ id: repo.id, name: repo.name })}
      title={`${repo.name}: ${repo.branch ?? "detached HEAD"}${repo.upstream ? `, tracking ${repo.upstream}` : ""}. Click to switch branch.`}
      className="flex min-w-0 cursor-pointer items-center gap-1 rounded px-1 hover:bg-row-hover hover:text-bright">
      <BranchIcon className="size-3 shrink-0" />
      {repos.length > 1 && <span className="truncate text-faint">{repo.name} ·</span>}
      <span className="truncate">{repo.branch ?? "detached"}</span>
      {distance && <span className="shrink-0 text-faint">{distance}</span>}
    </button>
  );
}
