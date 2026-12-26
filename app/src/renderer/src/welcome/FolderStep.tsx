import type { ReactNode } from "react";
import type { Project } from "@shared/dashboard";
import { Button } from "../components/Button";
import { FolderIcon } from "../components/icons";
import { useWorkspaces } from "../store/workspaces";

export function FolderStep({ projects, home, next }: { projects: Project[]; home: string; next: ReactNode }) {
  const { add, addPath } = useWorkspaces.getState();
  return (
    <>
      {projects.length > 0 && (
        <ul aria-label="Folders you worked in lately" className="mb-4 divide-y divide-border overflow-hidden rounded-xl border border-border">
          {projects.map((p) => (
            <li key={p.path}>
              <button type="button" onClick={() => void addPath(p.path)}
                className="flex h-11 w-full cursor-pointer items-center gap-3 px-4 text-left hover:bg-row-hover">
                <FolderIcon className="size-4 shrink-0 text-muted" />
                <span className="shrink-0 text-title text-bright">{p.name}</span>
                <span className="min-w-0 truncate text-body text-faint">{p.path.startsWith(`${home}/`) ? `~${p.path.slice(home.length)}` : p.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-4">
        <Button variant={projects.length ? "secondary" : "primary"} onClick={() => void add()}>{projects.length ? "Choose another folder…" : "Choose a folder…"}</Button>
        {next}
      </div>
    </>
  );
}
