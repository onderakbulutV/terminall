import { useState } from "react";
import { IconOnlyButton } from "../../../components/Button";
import { ChevronIcon, FolderIcon, PlusIcon } from "../../../components/icons";
import { MenuButton, MenuItem } from "../../../components/Menu";

export interface ProjectChoice {
  path: string;
  label: string;
  sub: string;
}

/** The request field's +: what can be added to the request. For now a project (its name goes in at the cursor,
 *  for you to edit); the list opens inside the menu. */
export function AddMenu({ projects, onProject }: { projects: ProjectChoice[]; onProject(path: string): void }) {
  const [list, setList] = useState(false);
  return (
    <MenuButton up align="left" onClose={() => setList(false)} button={({ toggle, props }) => (
      <IconOnlyButton label="Add to the request" {...props} onClick={toggle}><PlusIcon className="size-4" /></IconOnlyButton>
    )}>
      {!list ? (
        <MenuItem keepOpen icon={<FolderIcon className="size-4" />} disabled={!projects.length} onClick={() => setList(true)}>
          <span className="flex-1">{projects.length ? "Add a project" : "No project known yet"}</span>
          {projects.length > 0 && <ChevronIcon open={false} className="size-3.5 text-muted" />}
        </MenuItem>
      ) : (
        <>
          <MenuItem keepOpen icon={<ChevronIcon open={false} className="size-3.5 rotate-180" />} onClick={() => setList(false)}>
            <span className="text-muted">Projects</span>
          </MenuItem>
          <div className="max-h-64 overflow-y-auto">
            {projects.map((p) => (
              <MenuItem key={p.path} onClick={() => onProject(p.path)}>
                <span className="min-w-0 truncate" title={p.sub}>{p.label}</span>
              </MenuItem>
            ))}
          </div>
        </>
      )}
    </MenuButton>
  );
}
