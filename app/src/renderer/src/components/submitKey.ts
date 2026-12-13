/** ⌘Enter, and not while an input method is composing (its Enter picks a candidate). */
export const isSubmitKey = (e: { metaKey: boolean; key: string; isComposing?: boolean; keyCode?: number }): boolean =>
  e.metaKey && e.key === "Enter" && !e.isComposing && e.keyCode !== 229;
