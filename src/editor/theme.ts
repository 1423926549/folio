import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { ThemeMode } from "../types";

export const warmLightHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "#9e4425", fontWeight: "600" },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: "#2c2825" },
  { tag: [tags.propertyName, tags.attributeName], color: "#8c4a2b" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "#2d5f7d" },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: "#99571d" },
  { tag: [tags.definition(tags.name), tags.separator], color: "#2c2825" },
  {
    tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace],
    color: "#8b5e18",
  },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.special(tags.string)], color: "#5e6a50" },
  { tag: [tags.meta, tags.comment], color: "#978e83", fontStyle: "italic" },
  { tag: tags.string, color: "#3b6e4c" },
  { tag: tags.atom, color: "#99571d" },
  { tag: tags.invalid, color: "#b54037" },
]);

export const folioEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--ink-primary)",
    fontSize: "16px",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-body)",
    lineHeight: "1.82",
    overflow: "visible",
  },
  ".cm-content": {
    padding: "0",
    caretColor: "var(--accent)",
    minHeight: "calc(100vh - 200px)",
  },
  ".cm-line": {
    padding: "1px 0",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    {
      backgroundColor: "var(--selection-bg)",
    },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    border: "none",
    color: "var(--ink-muted)",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--search-match-bg)",
    borderRadius: "3px",
    outline: "1px solid var(--accent-soft)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--accent-soft)",
    outline: "1.5px solid var(--accent)",
  },
});

export const folioSourceTheme = EditorView.theme({
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    fontSize: "14.5px",
    lineHeight: "1.8",
  },
  ".cm-gutters": {
    paddingRight: "10px",
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--active-line-bg)",
  },
});

export function getSyntaxThemeExtension(theme: ThemeMode): Extension {
  if (theme === "dark") {
    return oneDark;
  }
  return syntaxHighlighting(warmLightHighlightStyle);
}
