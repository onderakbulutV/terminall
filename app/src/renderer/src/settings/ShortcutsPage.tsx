import { Fragment } from "react";
import { Group, Wide } from "./controls";
import { SHORTCUTS } from "./shortcuts";

/** Settings › Keyboard shortcuts: every key, by where it works. */
export function ShortcutsPage() {
  return (
    <>
      {SHORTCUTS.map((group) => (
        <Group key={group.title} title={group.title}>
          <Wide>
            <p className="mb-2 text-[11px] text-muted">{group.about}</p>
            <dl className="grid grid-cols-[minmax(9rem,auto)_1fr] gap-x-6 gap-y-1.5 text-xs">
              {group.keys.map(([keys, what]) => (
                <Fragment key={keys}>
                  <dt className="whitespace-nowrap">
                    {keys.split(" or ").map((k, i) => (
                      <Fragment key={k}>
                        {i > 0 && <span className="text-muted"> or </span>}
                        <kbd className="rounded border border-border bg-bar px-1.5 py-0.5 font-mono text-[11px] text-bright">{k}</kbd>
                      </Fragment>
                    ))}
                  </dt>
                  <dd className="text-text">{what}</dd>
                </Fragment>
              ))}
            </dl>
          </Wide>
        </Group>
      ))}
    </>
  );
}
