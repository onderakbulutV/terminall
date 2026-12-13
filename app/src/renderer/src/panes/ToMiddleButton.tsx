import { IconOnlyButton } from "../components/Button";
import { ToMiddleIcon } from "../components/icons";
import { useTabs } from "../store/tabs";
import { usePlace } from "./place";

/** In the side panel's header: shows its tab in the middle instead (nothing in the middle). */
export function ToMiddleButton({ tabId }: { tabId: string }) {
  if (usePlace() !== "side") return null;
  return (
    <IconOnlyButton label="Show in the middle" size="sm" onClick={() => useTabs.getState().toMiddle(tabId)}>
      <ToMiddleIcon className="size-4" />
    </IconOnlyButton>
  );
}
