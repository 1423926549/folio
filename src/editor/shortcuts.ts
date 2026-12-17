import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import type { StateCommand } from "@codemirror/state";
import type { KeyBinding } from "@codemirror/view";
import { setHeadingLevel, toggleInlineWrap } from "./commands";
import { setPendingHeadingLineEffect } from "./livePreview";

// Smooth Backspace at the visible start of a committed heading or blockquote:
// H2 -> H1 (revealing `# `), H1 / Quote -> plain paragraph.
const backspaceCommittedBlockPrefix: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const match = line.text.match(/^(\s{0,3})(#{1,6})(\s+)/);
  if (match) {
    const visibleStart = line.from + match[0].length;
    if (sel.head !== visibleStart) return false;

    const hashes = match[2];
    if (hashes.length === 1) {
      // Unwrap H1 to plain paragraph
      dispatch(
        state.update({
          changes: { from: line.from, to: visibleStart, insert: "" },
          selection: { anchor: line.from },
          effects: setPendingHeadingLineEffect.of(null),
        })
      );
      return true;
    }

    // Downgrade H(n) -> H(n-1) and reveal the remaining `# ` in pending state
    const removePos = line.from + match[1].length + hashes.length - 1;
    dispatch(
      state.update({
        changes: { from: removePos, to: removePos + 1, insert: "" },
        selection: { anchor: visibleStart - 1 },
        effects: setPendingHeadingLineEffect.of(line.number),
      })
    );
    return true;
  }

  const quoteMatch = line.text.match(/^(\s{0,3}(?:>\s*)*)(>[ \t]?)/);
  if (quoteMatch) {
    const markFrom = line.from + quoteMatch[1].length;
    const markTo = line.from + quoteMatch[0].length;
    if (sel.head === markTo) {
      dispatch(
        state.update({
          changes: { from: markFrom, to: markTo, insert: "" },
          selection: { anchor: markFrom },
        })
      );
      return true;
    }
  }

  return false;
};

// Smart Enter for Task Lists (`- [x] text` -> `- [ ] `), empty blockquotes, and normal lists
const smartMarkdownEnter: StateCommand = (target) => {
  const { state, dispatch } = target;
  const sel = state.selection.main;
  if (sel.empty) {
    const line = state.doc.lineAt(sel.head);
    const taskMatch = line.text.match(/^(\s*)([-*+])\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch && sel.head === line.to) {
      if (taskMatch[4].trim().length === 0) {
        dispatch(
          state.update({
            changes: { from: line.from, to: line.to, insert: "" },
            selection: { anchor: line.from },
          })
        );
        return true;
      }
      const nextPrefix = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
      dispatch(
        state.update({
          changes: { from: sel.head, to: sel.head, insert: nextPrefix },
          selection: { anchor: sel.head + nextPrefix.length },
        })
      );
      return true;
    }

    // Exit empty blockquote line cleanly with a blank separator line
    const emptyQuoteMatch = line.text.match(/^(\s{0,3}(?:>\s*)+)$/);
    if (emptyQuoteMatch && sel.head > line.from) {
      const quoteCount = (line.text.match(/>/g) ?? []).length;
      if (quoteCount > 1) {
        const outer = line.text.replace(/>\s*$/, "");
        dispatch(
          state.update({
            changes: { from: line.from, to: line.to, insert: outer },
            selection: { anchor: line.from + outer.length },
          })
        );
        return true;
      }

      const prevHasQuote =
        line.number > 1 &&
        /^\s{0,3}>/.test(state.doc.line(line.number - 1).text);
      const insertText = prevHasQuote ? state.lineBreak : "";
      dispatch(
        state.update({
          changes: { from: line.from, to: line.to, insert: insertText },
          selection: { anchor: line.from + insertText.length },
        })
      );
      return true;
    }

    // Check if inside FencedCode (do normal newline, not list continuation)
    let inFence = false;
    const tree = syntaxTree(state);
    let node = tree.resolveInner(sel.head, -1);
    while (node.parent) {
      if (node.name === "FencedCode") {
        inFence = true;
        break;
      }
      node = node.parent;
    }
    if (inFence) return false;
  }

  return insertNewlineContinueMarkup(target);
};

export const folioMarkdownKeymap: KeyBinding[] = [
  { key: "Enter", run: smartMarkdownEnter },
  { key: "Backspace", run: backspaceCommittedBlockPrefix },
  { key: "Mod-1", run: setHeadingLevel(1) },
  { key: "Mod-2", run: setHeadingLevel(2) },
  { key: "Mod-3", run: setHeadingLevel(3) },
  { key: "Mod-4", run: setHeadingLevel(4) },
  { key: "Mod-5", run: setHeadingLevel(5) },
  { key: "Mod-6", run: setHeadingLevel(6) },
  { key: "Mod-0", run: setHeadingLevel(0) },
  { key: "Mod-b", run: toggleInlineWrap("**", "加粗文本") },
  { key: "Mod-i", run: toggleInlineWrap("*", "斜体文本") },
  { key: "Mod-Shift-x", run: toggleInlineWrap("~~", "删除线文本") },
  { key: "Mod-`", run: toggleInlineWrap("`", "code") },
  { key: "Mod-k", run: toggleInlineWrap("", "链接文本", true) },
];
