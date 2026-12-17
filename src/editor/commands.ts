import { syntaxTree } from "@codemirror/language";
import type { EditorState, StateCommand } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { setPendingHeadingLineEffect } from "./livePreview";
import { requestTableCellFocus, serializeMarkdownTable } from "./tableWidget";

export interface ActiveFormatState {
  headingLevel: number;
  isQuote: boolean;
  isBullet: boolean;
  isOrdered: boolean;
  isTask: boolean;
  isBold: boolean;
  isItalic: boolean;
  isStrike: boolean;
  isInlineCode: boolean;
}

export function getActiveFormatState(state: EditorState): ActiveFormatState {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const text = line.text;

  const hMatch = text.match(/^\s{0,3}(#{1,6})(?:\s|$)/);
  const headingLevel = hMatch ? hMatch[1].length : 0;
  const isQuote = /^\s{0,3}>/.test(text);
  const isTask = /^\s*[-*+]\s+\[[ xX]\]/.test(text);
  const isBullet = !isTask && /^\s*[-*+]\s+/.test(text);
  const isOrdered = /^\s*\d+\.\s+/.test(text);

  let isBold = false;
  let isItalic = false;
  let isStrike = false;
  let isInlineCode = false;

  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(
      head,
      side
    );
    while (node) {
      if (node.name === "StrongEmphasis") isBold = true;
      else if (node.name === "Emphasis") isItalic = true;
      else if (node.name === "Strikethrough") isStrike = true;
      else if (node.name === "InlineCode") isInlineCode = true;
      node = node.parent;
    }
  }

  return {
    headingLevel,
    isQuote,
    isBullet,
    isOrdered,
    isTask,
    isBold,
    isItalic,
    isStrike,
    isInlineCode,
  };
}

export function setHeadingLevel(level: number): StateCommand {
  return ({ state, dispatch }) => {
    const line = state.doc.lineAt(state.selection.main.head);
    const stripped = line.text.replace(/^\s{0,3}#{1,6}\s*/, "");
    const prefix = level > 0 ? `${"#".repeat(level)} ` : "";
    const nextText = `${prefix}${stripped}`;
    const cursorOffsetInBody = Math.max(
      0,
      state.selection.main.head -
        line.from -
        (line.text.length - stripped.length)
    );
    const nextAnchor = line.from + prefix.length + cursorOffsetInBody;
    dispatch(
      state.update({
        changes: { from: line.from, to: line.to, insert: nextText },
        selection: { anchor: nextAnchor },
        effects: setPendingHeadingLineEffect.of(null),
      })
    );
    return true;
  };
}

export function toggleInlineWrap(
  marker: string,
  placeholder: string,
  cursorShiftOnLink = false
): StateCommand {
  return ({ state, dispatch }) => {
    const { from, to, empty } = state.selection.main;
    if (cursorShiftOnLink) {
      const selected = state.sliceDoc(from, to) || placeholder;
      const inserted = `[${selected}](https://)`;
      const urlStart = from + selected.length + 3;
      const urlEnd = urlStart + "https://".length;
      dispatch(
        state.update({
          changes: { from, to, insert: inserted },
          selection: { anchor: urlStart, head: urlEnd },
        })
      );
      return true;
    }

    if (empty) {
      const inserted = `${marker}${placeholder}${marker}`;
      dispatch(
        state.update({
          changes: { from, to, insert: inserted },
          selection: {
            anchor: from + marker.length,
            head: from + marker.length + placeholder.length,
          },
        })
      );
      return true;
    }

    const selected = state.sliceDoc(from, to);
    if (
      selected.startsWith(marker) &&
      selected.endsWith(marker) &&
      selected.length >= marker.length * 2
    ) {
      const unwrapped = selected.slice(marker.length, -marker.length);
      dispatch(
        state.update({
          changes: { from, to, insert: unwrapped },
          selection: { anchor: from, head: from + unwrapped.length },
        })
      );
      return true;
    }

    const before = state.sliceDoc(Math.max(0, from - marker.length), from);
    const after = state.sliceDoc(
      to,
      Math.min(state.doc.length, to + marker.length)
    );
    if (before === marker && after === marker) {
      dispatch(
        state.update({
          changes: [
            { from: from - marker.length, to: from, insert: "" },
            { from: to, to: to + marker.length, insert: "" },
          ],
          selection: {
            anchor: from - marker.length,
            head: to - marker.length,
          },
        })
      );
      return true;
    }

    const wrapped = `${marker}${selected}${marker}`;
    dispatch(
      state.update({
        changes: { from, to, insert: wrapped },
        selection: {
          anchor: from + marker.length,
          head: from + marker.length + selected.length,
        },
      })
    );
    return true;
  };
}

export type BlockPrefixKind = "quote" | "bullet" | "ordered" | "task";

function matchesKind(text: string, kind: BlockPrefixKind): boolean {
  switch (kind) {
    case "quote":
      return /^\s{0,3}>/.test(text);
    case "task":
      return /^\s*[-*+]\s+\[[ xX]\]/.test(text);
    case "bullet":
      return !/^\s*[-*+]\s+\[[ xX]\]/.test(text) && /^\s*[-*+]\s+/.test(text);
    case "ordered":
      return /^\s*\d+\.\s+/.test(text);
  }
}

export function toggleLinePrefix(kind: BlockPrefixKind): StateCommand {
  return ({ state, dispatch }) => {
    const sel = state.selection.main;
    const startLineNum = state.doc.lineAt(sel.from).number;
    const endPos =
      !sel.empty && sel.to > sel.from && state.doc.lineAt(sel.to).from === sel.to
        ? sel.to - 1
        : sel.to;
    const endLineNum = Math.max(
      startLineNum,
      state.doc.lineAt(endPos).number
    );

    const lines = [];
    for (let ln = startLineNum; ln <= endLineNum; ln++) {
      lines.push(state.doc.line(ln));
    }

    const allMatch = lines.every((l) => matchesKind(l.text, kind));
    const changes: { from: number; to: number; insert: string }[] = [];
    let lastDelta = 0;

    lines.forEach((line, idx) => {
      const stripRe =
        /^(\s*)(?:>\s*|[-*+]\s+\[[ xX]\]\s*|[-*+]\s+|\d+\.\s+|#{1,6}\s+)/;
      const m = line.text.match(stripRe);
      const indent = m?.[1] ?? (line.text.match(/^(\s*)/)?.[1] ?? "");
      const body = m ? line.text.slice(m[0].length) : line.text.slice(indent.length);

      let nextPrefix = "";
      if (!allMatch) {
        if (kind === "quote") nextPrefix = "> ";
        else if (kind === "bullet") nextPrefix = "- ";
        else if (kind === "ordered") nextPrefix = `${idx + 1}. `;
        else nextPrefix = "- [ ] ";
      }

      const nextText = `${indent}${nextPrefix}${body}`;
      lastDelta = nextText.length - line.text.length;
      if (nextText !== line.text) {
        changes.push({ from: line.from, to: line.to, insert: nextText });
      }
    });

    if (changes.length === 0) return false;
    const anchorPos = sel.empty
      ? Math.max(lines[0].from, sel.head + lastDelta)
      : lines[0].from;
    dispatch(
      state.update({
        changes,
        selection: { anchor: anchorPos },
        scrollIntoView: true,
      })
    );
    return true;
  };
}

function insertBlockSnippet(
  state: EditorState,
  blockText: string,
  cursorOffsetInBlock: number
): {
  changes: { from: number; to: number; insert: string };
  blockStart: number;
  cursorPos: number;
} {
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);

  let insertFrom = from;
  let insertTo = to;
  let prefix = "";
  let suffix = "";

  if (from === to && line.text.trim().length === 0) {
    // Replace empty line directly
    insertFrom = line.from;
    insertTo = line.to;
    if (line.number > 1 && state.doc.line(line.number - 1).text.trim().length > 0) {
      prefix = "\n";
    }
  } else {
    const before = state.sliceDoc(Math.max(0, from - 2), from);
    if (from > 0) {
      if (!before.endsWith("\n")) {
        prefix = "\n\n";
      } else if (!before.endsWith("\n\n")) {
        prefix = "\n";
      }
    }
  }

  const nextLine =
    insertTo < state.doc.length
      ? state.doc.sliceString(insertTo, Math.min(state.doc.length, insertTo + 2))
      : "";
  if (insertTo >= state.doc.length) {
    suffix = "\n";
  } else if (!nextLine.startsWith("\n")) {
    suffix = "\n\n";
  } else if (!nextLine.startsWith("\n\n")) {
    suffix = "\n";
  }

  const blockStart = insertFrom + prefix.length;
  return {
    changes: {
      from: insertFrom,
      to: insertTo,
      insert: `${prefix}${blockText}${suffix}`,
    },
    blockStart,
    cursorPos: blockStart + cursorOffsetInBlock,
  };
}

export function insertTableCommand(rows: number, cols: number) {
  return (view: EditorView): boolean => {
    const safeRows = Math.max(2, Math.min(12, rows));
    const safeCols = Math.max(1, Math.min(10, cols));

    const headers = Array.from({ length: safeCols }, (_, i) => `列 ${i + 1}`);
    const alignments = Array.from({ length: safeCols }, () => "left" as const);
    const bodyRows = Array.from({ length: safeRows - 1 }, () =>
      Array.from({ length: safeCols }, () => "")
    );

    const tableMd = serializeMarkdownTable({
      headers,
      alignments,
      rows: bodyRows,
    });

    const plan = insertBlockSnippet(view.state, tableMd, 0);
    requestTableCellFocus(view, plan.blockStart, 0, 0, true);
    view.dispatch({
      changes: plan.changes,
      selection: { anchor: plan.blockStart },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  };
}

export function insertCodeBlockCommand(lang = "ts"): StateCommand {
  return ({ state, dispatch }) => {
    const openFence = `\`\`\`${lang}\n`;
    const snippet = `${openFence}\n\`\`\``;
    const plan = insertBlockSnippet(state, snippet, openFence.length);
    dispatch(
      state.update({
        changes: plan.changes,
        selection: { anchor: plan.cursorPos },
        scrollIntoView: true,
      })
    );
    return true;
  };
}

export const insertMathBlockCommand: StateCommand = ({ state, dispatch }) => {
  const open = "$$\n";
  const snippet = `${open}\n$$`;
  const plan = insertBlockSnippet(state, snippet, open.length);
  dispatch(
    state.update({
      changes: plan.changes,
      selection: { anchor: plan.cursorPos },
      scrollIntoView: true,
    })
  );
  return true;
};

export const insertMermaidBlockCommand: StateCommand = ({ state, dispatch }) => {
  const body = "flowchart LR\n  A[开始] --> B[完成]";
  const open = "```mermaid\n";
  const snippet = `${open}${body}\n\`\`\``;
  const plan = insertBlockSnippet(state, snippet, open.length);
  dispatch(
    state.update({
      changes: plan.changes,
      selection: { anchor: plan.cursorPos },
      scrollIntoView: true,
    })
  );
  return true;
};

export const insertHorizontalRuleCommand: StateCommand = ({ state, dispatch }) => {
  const snippet = "---";
  const plan = insertBlockSnippet(state, snippet, snippet.length);
  dispatch(
    state.update({
      changes: plan.changes,
      selection: { anchor: Math.min(plan.blockStart + snippet.length + 1, plan.changes.from + plan.changes.insert.length) },
      scrollIntoView: true,
    })
  );
  return true;
};
