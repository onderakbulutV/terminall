import { useState } from "react";
import { buttonClass } from "../../../components/Button";
import { CheckIcon, ChevronIcon } from "../../../components/icons";
import { openSettings } from "../../../settings/openSettings";
import { Menu, MenuItem } from "../../../sidebar/Menu";
import { useSettings } from "../../../store/settings";
import { draftedByLabel, modelLabel } from "../requestRules";

/** Who drafts, beside the microphone: the model's name, and a menu to choose another (for Claude Code and the API,
 *  which have models to choose from), or to change who drafts in Settings. Its tip says what drafting sends. */
export function ModelMenu({ provider, model, about }: { provider: string; model: string; about: string }) {
  const view = useSettings((s) => s.view);
  const change = useSettings((s) => s.change);
  const [open, setOpen] = useState(false);
  const choosable = provider === "claude-code" || provider === "anthropic";
  const current = view?.settings.agent.model ?? model;
  const close = () => setOpen(false);
  const choose = (m: string) => {
    close();
    if (view) void change({ agent: { ...view.settings.agent, model: m } });
  };
  return (
    <div className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={about}
        className={buttonClass("ghost", "md", "px-2.5 font-normal")}>
        {draftedByLabel(provider, choosable ? current : model)}
        <ChevronIcon open className="size-3.5 text-muted" />
      </button>
      {open && (
        <Menu up align="right" onClose={close}>
          {choosable && view?.agent.models.map((m) => (
            <MenuItem key={m} icon={m === current ? <CheckIcon className="size-4 text-accent" /> : <span className="size-4" />} onClick={() => choose(m)}>
              {modelLabel(m)}
            </MenuItem>
          ))}
          {choosable && <div className="my-1 border-t border-border" />}
          <MenuItem icon={<span className="size-4" />} onClick={() => { close(); openSettings("agent"); }}>Change who drafts…</MenuItem>
        </Menu>
      )}
    </div>
  );
}
