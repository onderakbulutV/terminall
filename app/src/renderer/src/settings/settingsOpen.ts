import { create } from "zustand";
import type { PageId } from "./pages";

export const useSettingsDialog = create<{ open: boolean; page?: PageId; spot?: string }>()(() => ({ open: false }));

export const closeSettings = (): void => useSettingsDialog.setState({ open: false });
