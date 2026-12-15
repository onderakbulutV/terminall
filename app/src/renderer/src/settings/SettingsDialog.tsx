import { IconOnlyButton } from "../components/Button";
import { CloseIcon } from "../components/icons";
import { Modal } from "../components/Modal";
import { closeSettings, useSettingsDialog } from "./settingsOpen";
import { SettingsSheet } from "./SettingsSheet";

export function SettingsDialog() {
  const { open, page, spot } = useSettingsDialog();
  if (!open) return null;
  return (
    <Modal label="Settings" onClose={closeSettings} className="relative flex h-[min(760px,88vh)] w-[min(1040px,92vw)] overflow-hidden bg-bg">
      <SettingsSheet args={{ page, spot }} close={closeSettings} />
      <IconOnlyButton label="Close Settings (Esc)" size="sm" onClick={closeSettings} className="absolute top-3 right-3">
        <CloseIcon className="size-4" />
      </IconOnlyButton>
    </Modal>
  );
}
