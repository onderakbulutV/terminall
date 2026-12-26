import { Button } from "../components/Button";
import { AdjustIcon } from "../components/icons";
import { MenuButton, MenuCheck, MenuItem, MenuSeparator } from "../components/Menu";
import { openSettings } from "../settings/openSettings";
import { useDashboard } from "../store/dashboard";
import { useLayout } from "../store/layout";
import { useSettings } from "../store/settings";
import { groupShown, withGroup, type ColumnGroup } from "./columns";

/** What the overview shows besides the sessions that wait or work. */
export function ViewMenu() {
  const { idleOpen, feedShown, flip } = useLayout();
  const includeClosed = useDashboard((s) => s.options.includeClosed);
  const showClosed = useDashboard((s) => s.showClosed);
  const columns = useSettings((s) => s.view?.settings.hidden_columns);
  const change = useSettings((s) => s.change);
  const group = (id: ColumnGroup, label: string) => columns && (
    <MenuCheck on={groupShown(columns.sessions, id)}
      onChange={(on) => void change({ hidden_columns: { ...columns, sessions: withGroup(columns.sessions, id, on) } })}>{label}</MenuCheck>
  );
  return (
    <MenuButton button={({ toggle, props }) => (
      <Button variant="ghost" size="sm" title="Choose what the overview shows" onClick={toggle} {...props}>
        <AdjustIcon className="size-4" />View
      </Button>
    )}>
      <MenuCheck on={idleOpen} onChange={() => flip("idleOpen")}>Idle sessions</MenuCheck>
      <MenuCheck on={includeClosed} onChange={showClosed}>Closed sessions</MenuCheck>
      <MenuSeparator />
      {group("cost", "Cost")}
      {group("tokens", "Tokens")}
      <MenuCheck on={feedShown} onChange={() => flip("feedShown")}>Live feed</MenuCheck>
      <MenuSeparator />
      <MenuItem icon={<span />} onClick={() => openSettings("columns")}>All columns…</MenuItem>
    </MenuButton>
  );
}
