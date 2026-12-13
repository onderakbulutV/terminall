/** ⌘Enter, and not while an input method is composing (its Enter picks a candidate). */
export const isSubmitKey = (e: { metaKey: boolean; key: string; isComposing?: boolean; keyCode?: number }): boolean =>
  e.metaKey && e.key === "Enter" && !e.isComposing && e.keyCode !== 229;

/** Enter alone (Shift+Enter is a new line), or ⌘Enter; not while an input method is composing. */
export const isEnterSendKey = (e: { metaKey: boolean; shiftKey: boolean; altKey?: boolean; key: string; isComposing?: boolean; keyCode?: number }): boolean =>
  e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
