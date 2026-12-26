import { useEffect, useRef } from "react";
import { badgeOf, type ChangedFileRow, type ChangesView } from "@shared/changes";
import { countsText, repoState, TONE_CLASS } from "./changesLogic";

interface Props {
  view: ChangesView;
  chosen: string | null;
  onChoose(id: string): void;
  onOpen(id: string): void;
}

/** The changed files by repository and folder; a click shows a file, a double click shows it full width. */
export function ChangeList({ view, chosen, onChoose, onOpen }: Props) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  return (
    <div ref={list} className="min-h-0 overflow-y-auto border-r border-border py-1 font-mono text-body">
      {view.repos.map((repo, r) => {
        const state = repoState(repo);
        return (
          <div key={repo.name ?? `outside-${r}`} className="mb-2">
            {repo.name === null ? (
              <p className="px-3 py-0.5 font-semibold text-muted">files outside git</p>
            ) : (
              <p className="px-3 py-0.5">
                <b className="text-blue">⎇ {repo.name}</b>
                <span className={state.dirty ? "text-warn" : "text-ok"}>  {state.text}</span>
                <span className="text-faint">{state.committed}</span>
              </p>
            )}
            {repo.folders.map((folder) => (
              <div key={folder.name}>
                <p className="px-3 pt-0.5 text-faint">{folder.name}</p>
                {folder.files.map((f) => (
                  <FileRow key={f.id} file={f} chosen={f.id === chosen} onChoose={onChoose} onOpen={onOpen} />
                ))}
              </div>
            ))}
          </div>
        );
      })}
      {view.empty && <p className="px-3 py-2 text-muted">{view.empty}</p>}
    </div>
  );
}

interface FileRowProps {
  file: ChangedFileRow;
  chosen: boolean;
  onChoose(id: string): void;
  onOpen(id: string): void;
}

function FileRow({ file, chosen, onChoose, onOpen }: FileRowProps) {
  const badge = badgeOf(file.badge);
  const counts = countsText(file.adds, file.dels);
  return (
    <p aria-selected={chosen} onClick={() => onChoose(file.id)} onDoubleClick={() => onOpen(file.id)}
      className={`cursor-pointer truncate py-0.5 pr-2 pl-6 ${chosen ? "bg-accent/15" : "hover:bg-row-hover"}`} title={badge.meaning}>
      <b className={TONE_CLASS[badge.tone]}>{badge.glyph} </b>
      <span className={file.committed ? "text-text" : "font-semibold text-bright"}>{file.name}</span>
      {counts && <span className="text-ok2">  {counts.split(" ")[0]}</span>}
      {counts && <span className="text-err"> {counts.split(" ")[1]}</span>}
      {file.by && <span className="text-faint">  ● {file.by}</span>}
    </p>
  );
}
