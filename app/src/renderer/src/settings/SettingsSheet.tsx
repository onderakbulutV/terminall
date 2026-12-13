import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  BellIcon, ChatIcon, ColumnsIcon, KeyboardIcon, MicIcon, PaletteIcon, SearchIcon, TagIcon, WarningIcon,
} from "../components/icons";
import type { SheetProps } from "../sheets/registry";
import { useSettings } from "../store/settings";
import { filterPages, findPage, type PageId } from "./pages";
import { SettingsPage } from "./SettingsPage";

/** Each page's mark in the list: a white symbol on a coloured tile, as in macOS's System Settings. */
const PAGE_ICON: Record<PageId, { Icon: ComponentType<{ className?: string }>; tile: string }> = {
  appearance: { Icon: PaletteIcon, tile: "bg-blue" },
  columns: { Icon: ColumnsIcon, tile: "bg-cyan" },
  tags: { Icon: TagIcon, tile: "bg-orange" },
  notifications: { Icon: BellIcon, tile: "bg-err" },
  alerts: { Icon: WarningIcon, tile: "bg-warn" },
  agent: { Icon: ChatIcon, tile: "bg-accent" },
  voice: { Icon: MicIcon, tile: "bg-pink" },
  shortcuts: { Icon: KeyboardIcon, tile: "bg-faint" },
};

function PageMark({ id }: { id: PageId }) {
  const { Icon, tile } = PAGE_ICON[id];
  return (
    <span className={`grid size-6 shrink-0 place-items-center rounded-md text-white ${tile}`}>
      <Icon className="size-4" />
    </span>
  );
}

/** Settings: the pages on the left (with a search field), the chosen page on the right. Opened with args.page (a
 *  page id) and args.spot (the session Settings › Tags shows). */
export function SettingsSheet({ args }: SheetProps) {
  const view = useSettings((s) => s.view);
  const [page, setPage] = useState<PageId>(findPage(args.page).id);
  const [filter, setFilter] = useState("");
  const main = useRef<HTMLElement>(null);
  useEffect(() => setPage(findPage(args.page).id), [args.page]);
  useEffect(() => {
    main.current?.scrollTo(0, 0);        // (scrollTo returns a promise here: an effect must not return it)
  }, [page]);

  if (!view) return <p className="p-6 text-body text-muted">Loading…</p>;
  const groups = filterPages(filter, view);
  const shown = findPage(page);
  const spot = typeof args.spot === "string" ? args.spot : null;
  return (
    <div className="flex h-full">
      <nav aria-label="Settings pages" className="flex w-64 shrink-0 flex-col border-r border-border bg-bar">
        <label className="mx-3 mt-3 mb-2 flex h-8 items-center gap-2 rounded-lg border border-border bg-bg px-2.5 text-muted focus-within:border-accent">
          <SearchIcon className="size-4 shrink-0" />
          <input type="search" placeholder="Search" spellCheck={false} aria-label="Find a setting" value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && groups.length) setPage(groups[0][1][0].id); }}
            className="min-w-0 flex-1 bg-transparent text-body text-bright outline-none placeholder:text-faint" />
        </label>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {groups.map(([group, pages]) => (
            <div key={group} className="mt-3 first:mt-1">
              <div className="px-2 pb-1 text-body font-semibold text-muted">{group}</div>
              {pages.map((p) => (
                <button key={p.id} type="button" aria-current={p.id === page ? "page" : undefined} onClick={() => setPage(p.id)}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-title ${
                    p.id === page ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`}>
                  <PageMark id={p.id} />
                  <span className="truncate">{p.title}</span>
                </button>
              ))}
            </div>
          ))}
          {!groups.length && <p className="px-2 py-1 text-body text-muted">Nothing matches.</p>}
        </div>
        <p className="truncate border-t border-border px-3 py-2.5 text-body text-faint" title={view.savedTo}>Saved to {view.savedTo}</p>
      </nav>
      <section ref={main} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[44rem] px-8 pt-7 pb-10">
          <header className="mb-6 flex items-center gap-3">
            <span className="[&>span]:size-9 [&>span]:rounded-lg [&_svg]:size-5"><PageMark id={shown.id} /></span>
            <div className="min-w-0">
              <h2 className="text-headline font-bold text-bright">{shown.title}</h2>
              <p className="text-body text-muted">{shown.about}</p>
            </div>
          </header>
          <SettingsPage id={shown.id} view={view} spot={spot} />
        </div>
      </section>
    </div>
  );
}
