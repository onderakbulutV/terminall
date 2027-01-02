import type { ReactNode } from "react";
import { buttonClass } from "../../../components/Button";
import { CheckIcon, ChevronIcon } from "../../../components/icons";
import { openSettings } from "../../../settings/openSettings";
import { MenuButton, MenuItem, MenuSeparator, SubMenu } from "../../../components/Menu";
import { DRAFT_LISTS, DRAFT_MODEL_KEYS, draftChoices, isDraftingCli, listStatus, OLDER_MODELS, splitOlder, type ModelChoice } from "../../../settings/modelChoices";
import { useAgentModels } from "../../../settings/useAgentModels";
import { useSettings } from "../../../store/settings";
import { draftedByLabel } from "../requestRules";

/** What Ally thinks with, beside the microphone: the model's name, and a menu to choose another among those its CLI lists (or
 *  its CLI's default), the older ones in a submenu, or to choose another coding agent for it in Settings. */
export function ModelMenu({ provider, model, about }: { provider: string; model: string; about: string }) {
  const view = useSettings((s) => s.view);
  const change = useSettings((s) => s.change);
  const cli = isDraftingCli(provider) ? provider : null;
  const { lists, loading } = useAgentModels(cli !== null);
  const list = cli ? lists[DRAFT_LISTS[cli]] : undefined;
  const current = cli && view ? view.settings.agent[DRAFT_MODEL_KEYS[cli]] : model;
  const choose = (m: string) => {
    if (view && cli) void change({ agent: { ...view.settings.agent, [DRAFT_MODEL_KEYS[cli]]: m } });
  };
  const { current: shown, older } = splitOlder(cli ? draftChoices(list, current) : [], current);
  const item = (c: ModelChoice, icon?: ReactNode) => (
    <MenuItem key={c.id || "default"} icon={icon} onClick={() => choose(c.id)}>{c.label}</MenuItem>
  );
  const status = cli ? listStatus(list, loading) : "";
  return (
    <MenuButton up align="right" button={({ toggle, props }) => (
      <button type="button" {...props} onClick={toggle} title={about} className={buttonClass("ghost", "md", "px-2.5 font-normal")}>
        {draftedByLabel(provider, current, list?.models)}
        <ChevronIcon open className="size-3.5 text-muted" />
      </button>
    )}>
      {shown.map((c) => item(c, c.id === current ? <CheckIcon className="size-4 text-accent" /> : <span className="size-4" />))}
      {older.length > 0 && <SubMenu icon={<span className="size-4" />} label={OLDER_MODELS}>{older.map((c) => item(c))}</SubMenu>}
      {status && <p className="max-w-72 px-3 py-1 text-body text-muted">{status}</p>}
      {cli && <MenuSeparator />}
      <MenuItem icon={<span className="size-4" />} onClick={() => openSettings("supervisor")}>Change what Ally thinks with</MenuItem>
    </MenuButton>
  );
}
