import { buttonClass } from "../../../components/Button";
import { CheckIcon, ChevronIcon } from "../../../components/icons";
import { openSettings } from "../../../settings/openSettings";
import { MenuButton, MenuItem, MenuSeparator } from "../../../components/Menu";
import { DRAFT_LISTS, DRAFT_MODEL_KEYS, draftChoices, isDraftingCli, listStatus } from "../../../settings/modelChoices";
import { useAgentModels } from "../../../settings/useAgentModels";
import { useSettings } from "../../../store/settings";
import { draftedByLabel } from "../requestRules";

/** Who drafts, beside the microphone: the model's name, and a menu to choose another among those its CLI lists (or
 *  its CLI's default), or to change who drafts in Settings. Its tip says what drafting sends. */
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
  const status = cli ? listStatus(list, loading) : "";
  return (
    <MenuButton up align="right" button={({ toggle, props }) => (
      <button type="button" {...props} onClick={toggle} title={about} className={buttonClass("ghost", "md", "px-2.5 font-normal")}>
        {draftedByLabel(provider, current, list?.models)}
        <ChevronIcon open className="size-3.5 text-muted" />
      </button>
    )}>
      {cli && draftChoices(list, current).map((c) => (
        <MenuItem key={c.id || "default"} icon={c.id === current ? <CheckIcon className="size-4 text-accent" /> : <span className="size-4" />}
          onClick={() => choose(c.id)}>
          {c.label}
        </MenuItem>
      ))}
      {status && <p className="max-w-72 px-3 py-1 text-body text-muted">{status}</p>}
      {cli && <MenuSeparator />}
      <MenuItem icon={<span className="size-4" />} onClick={() => openSettings("agent")}>Change who drafts…</MenuItem>
    </MenuButton>
  );
}
