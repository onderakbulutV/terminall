import { useEffect, useRef, useState } from "react";
import type { SheetProps } from "../sheets/registry";
import { useSettings } from "../store/settings";
import { filterPages, findPage, type PageId } from "./pages";
import { SettingsPage } from "./SettingsPage";

/** Settings: the pages on the left (with a filter), the chosen page on the right. Opened with args.page (a page
 *  id) and args.spot (the session Settings › Tags shows). */
export function SettingsSheet({ args }: SheetProps) {
  const view = useSettings((s) => s.view);
  const [page, setPage] = useState<PageId>(findPage(args.page).id);
  const [filter, setFilter] = useState("");
  const main = useRef<HTMLElement>(null);
  useEffect(() => setPage(findPage(args.page).id), [args.page]);
  useEffect(() => {
    main.current?.scrollTo(0, 0);        // (scrollTo returns a promise here: an effect must not return it)
  }, [page]);

  if (!view) return <p className="p-4 text-xs text-muted">Loading…</p>;
  const groups = filterPages(filter, view);
  const shown = findPage(page);
  const spot = typeof args.spot === "string" ? args.spot : null;
  return (
    <div className="flex h-full">
      <nav aria-label="Settings pages" className="flex w-56 shrink-0 flex-col border-r border-border bg-panel">
        <input type="search" placeholder="Find a setting" spellCheck={false} aria-label="Find a setting" value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && groups.length) setPage(groups[0][1][0].id); }}
          className="m-3 rounded-md border border-border bg-bar px-2.5 py-1.5 text-xs text-bright outline-none placeholder:text-faint focus:border-accent" />
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {groups.map(([group, pages]) => (
            <div key={group} className="mb-2">
              <div className="px-2 py-1 text-[10.5px] font-semibold tracking-wide text-faint uppercase">{group}</div>
              {pages.map((p) => (
                <button key={p.id} type="button" aria-current={p.id === page ? "page" : undefined} onClick={() => setPage(p.id)}
                  className={`block w-full cursor-pointer rounded-md px-2 py-1 text-left text-xs ${
                    p.id === page ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover hover:text-bright"}`}>
                  {p.title}
                </button>
              ))}
            </div>
          ))}
          {!groups.length && <p className="px-2 py-1 text-xs text-muted">Nothing matches</p>}
        </div>
        <p className="truncate border-t border-border px-3 py-2 text-[10.5px] text-faint" title={view.savedTo}>Saved to {view.savedTo}</p>
      </nav>
      <section ref={main} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-6 py-5">
          <h2 className="text-base font-semibold text-bright">{shown.title}</h2>
          <p className="mt-0.5 mb-5 text-xs text-muted">{shown.about}</p>
          <SettingsPage id={shown.id} view={view} spot={spot} />
        </div>
      </section>
    </div>
  );
}
