import { Fragment } from "react";
import { Group } from "./controls";
import { SHORTCUTS } from "./shortcuts";

/** Settings › Keyboard shortcuts: every key, by where it works; each row what it does, then its keys on the right. */
export function ShortcutsPage() {
  return (
    <>
      {SHORTCUTS.map((group) => (
        <Group key={group.title} title={group.title} about={group.about}>
          {group.keys.map(([keys, what]) => (
            <div key={keys} className="flex min-h-11 items-center gap-6 px-4 py-2">
              <span className="min-w-0 flex-1 text-title text-text">{what}</span>
              <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                {keys.split(" or ").map((k, i) => (
                  <Fragment key={k}>
                    {i > 0 && <span className="text-body text-muted">or</span>}
                    <kbd className="rounded-md border border-border bg-bar px-2 py-0.5 font-mono text-body text-bright">{k}</kbd>
                  </Fragment>
                ))}
              </span>
            </div>
          ))}
        </Group>
      ))}
    </>
  );
}
