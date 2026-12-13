import { describe, expect, it } from "vitest";
import { isEnterSendKey } from "./submitKey";

describe("sending with Enter", () => {
  it("sends on Enter or ⌘Enter, and leaves Shift+Enter and an input method's Enter for the text", () => {
    expect(isEnterSendKey({ key: "Enter", metaKey: false, shiftKey: false })).toBe(true);
    expect(isEnterSendKey({ key: "Enter", metaKey: true, shiftKey: false })).toBe(true);
    expect(isEnterSendKey({ key: "Enter", metaKey: false, shiftKey: true })).toBe(false);
    expect(isEnterSendKey({ key: "Enter", metaKey: false, shiftKey: false, isComposing: true })).toBe(false);
    expect(isEnterSendKey({ key: "Enter", metaKey: false, shiftKey: false, keyCode: 229 })).toBe(false);
    expect(isEnterSendKey({ key: "a", metaKey: false, shiftKey: false })).toBe(false);
  });
});
