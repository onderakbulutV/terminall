import { SearchIcon } from "../components/icons";
import { usePalette } from "../store/palette";
import { SEARCH_LABEL } from "./item";

export function SearchButton() {
  const show = usePalette((s) => s.show);
  return (
    <button type="button" onClick={show} aria-label={SEARCH_LABEL} title={`${SEARCH_LABEL} (⌘K)`}
      className="no-drag grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-row-hover hover:text-bright">
      <SearchIcon className="size-4" />
    </button>
  );
}
