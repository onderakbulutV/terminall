import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting, type LanguageSupport } from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { LanguageKey } from "./fileKinds";

export async function loadLanguage(key: LanguageKey): Promise<LanguageSupport> {
  switch (key) {
    case "javascript": return (await import("@codemirror/lang-javascript")).javascript();
    case "jsx": return (await import("@codemirror/lang-javascript")).javascript({ jsx: true });
    case "typescript": return (await import("@codemirror/lang-javascript")).javascript({ typescript: true });
    case "tsx": return (await import("@codemirror/lang-javascript")).javascript({ typescript: true, jsx: true });
    case "python": return (await import("@codemirror/lang-python")).python();
    case "json": return (await import("@codemirror/lang-json")).json();
    case "markdown": return (await import("@codemirror/lang-markdown")).markdown();
    case "css": return (await import("@codemirror/lang-css")).css();
    case "html": return (await import("@codemirror/lang-html")).html();
    case "yaml": return (await import("@codemirror/lang-yaml")).yaml();
    case "rust": return (await import("@codemirror/lang-rust")).rust();
    case "go": return (await import("@codemirror/lang-go")).go();
    case "sql": return (await import("@codemirror/lang-sql")).sql();
    case "xml": return (await import("@codemirror/lang-xml")).xml();
  }
}

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--color-bg)", color: "var(--color-text)", fontSize: "0.875rem" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--color-accent)", padding: "8px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-accent)", borderLeftWidth: "2px" },
  "&.cm-focused": { outline: "none" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "color-mix(in srgb, var(--color-accent) 28%, transparent) !important" },
  ".cm-gutters": { backgroundColor: "var(--color-bg)", color: "var(--color-faint)", border: "none", paddingLeft: "8px" },
  ".cm-activeLine": { backgroundColor: "var(--color-row-hover)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-text)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--color-blue) 18%, transparent)" },
  ".cm-matchingBracket": { backgroundColor: "color-mix(in srgb, var(--color-accent) 22%, transparent)", outline: "none" },
  ".cm-panels": { backgroundColor: "var(--color-bar)", color: "var(--color-text)", borderColor: "var(--color-border)" },
  ".cm-panels input, .cm-panels button": { fontSize: "0.875rem" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--color-warn) 30%, transparent)" },
});

const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: "var(--color-accent)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--color-ok2)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--color-orange)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--color-faint)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--color-blue)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--color-cyan)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--color-model)" },
  { tag: [t.tagName, t.heading], color: "var(--color-pink)", fontWeight: "600" },
  { tag: [t.link, t.url], color: "var(--color-blue)", textDecoration: "underline" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.invalid, color: "var(--color-err)" },
]);

export function editorExtensions(save: () => void, language: Extension, onChange: () => void, hint = ""): Extension[] {
  return [
    ...(hint ? [placeholder(hint)] : []),
    lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), drawSelection(), indentOnInput(),
    bracketMatching(), highlightSelectionMatches(), EditorState.tabSize.of(2), syntaxHighlighting(colours), theme, language,
    keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { save(); return true; } }, ...defaultKeymap, ...historyKeymap,
      ...searchKeymap, indentWithTab]),
    EditorView.updateListener.of((u) => { if (u.docChanged) onChange(); }),
  ];
}
