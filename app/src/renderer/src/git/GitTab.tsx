import type { GitTarget } from "@shared/git";
import { Change } from "../sheets/changes/DiffView";
import { useQuery } from "../sheets/useQuery";
import type { Tab } from "../store/tabs";

/** How often a shown diff is read again, while the file may still be changing. */
const EVERY_MS = 3000;

/** The Git tab: what the Git panel opened in the side panel. */
export function GitTab({ tab }: { tab: Tab }) {
  if (!tab.git) return null;
  return (
    <div className="absolute inset-0 overflow-auto bg-bg">
      <FileDiff target={tab.git} />
    </div>
  );
}

function FileDiff({ target }: { target: GitTarget }) {
  const loaded = useQuery("gitFile", { repo: target.repo, path: target.path }, EVERY_MS);
  if (loaded.state === "loading") return <p className="p-4 text-body text-muted">Loading…</p>;
  if (loaded.state === "error") return <p className="p-4 text-body text-muted">{loaded.error}</p>;
  return <Change change={loaded.value} />;
}
