import { useState } from "react";
import { IconOnlyButton } from "../../../components/Button";
import { ChevronIcon, FolderIcon, PlusIcon } from "../../../components/icons";
import { Menu, MenuItem } from "../../../sidebar/Menu";

export interface ProjectChoice {
  path: string;
  label: string;
  sub: string;
}

/** The request field's +: what can be added to the request. For now a project (its name goes in at the cursor,
 *  for you to edit); the list opens inside the menu. */
export function AddMenu({ projects, onProject }: { projects: ProjectChoice[]; onProject(path: string): void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(false);
  const close = () => { setOpen(false); setList(false); };
  return (
    <div className="relative">
      <IconOnlyButton label="Add to the request" aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <PlusIcon className="size-4" />
      </IconOnlyButton>
      {open && (
        <Menu up onClose={close}>
          {!list ? (
            <MenuItem icon={<FolderIcon className="size-4" />} disabled={!projects.length} onClick={() => setList(true)}>
              <span className="flex-1">{projects.length ? "Add a project" : "No project known yet"}</span>
              {projects.length > 0 && <ChevronIcon open={false} className="size-3.5 text-muted" />}
            </MenuItem>
          ) : (
            <>
              <MenuItem icon={<ChevronIcon open={false} className="size-3.5 rotate-180" />} onClick={() => setList(false)}>
                <span className="text-muted">Projects</span>
              </MenuItem>
              <div className="max-h-64 overflow-y-auto">
                {projects.map((p) => (
                  <MenuItem key={p.path} onClick={() => { close(); onProject(p.path); }}>
                    <span className="min-w-0 truncate" title={p.sub}>{p.label}</span>
                  </MenuItem>
                ))}
              </div>
            </>
          )}
        </Menu>
      )}
    </div>
  );
}
