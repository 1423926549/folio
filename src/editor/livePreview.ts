import { syntaxTree } from "@codemirror/language";
import {
  type EditorState,
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { findDisplayMathBlocks } from "./blockDecorations";
import {
  BulletWidget,
  CheckboxWidget,
  CodeFenceHeaderWidget,
  HrWidget,
  InlineMathWidget,
} from "./widgets";

export const setPendingHeadingLineEffect = StateEffect.define<number | null>();

export const pendingHeadingLineField = StateField.define<number | null>({
  create() {
    return null;
  },
  update(prev, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPendingHeadingLineEffect)) {
        return effect.value;
      }
    }

    if (tr.docChanged) {
      let insertedNewline = false;
      tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
        if (inserted.lines > 1) {
          insertedNewline = true;
        }
      });
      if (insertedNewline) {
        return null;
      }

      const head = tr.state.selection.main.head;
      const headLine = tr.state.doc.lineAt(head);
      const prefixMatch = headLine.text.match(/^\s{0,3}(#{1,6})(\s|$)/);
      if (!prefixMatch) {
        return null;
      }

      const oldPos = Math.min(
        tr.startState.doc.length,
        Math.max(0, tr.changes.desc.invertedDesc.mapPos(headLine.from, -1))
      );
      const oldLine = tr.startState.doc.lineAt(oldPos);
      const oldWasHeading = /^\s{0,3}#{1,6}\s/.test(oldLine.text);

      const prefixEnd = headLine.from + prefixMatch[0].length;
      let changedPrefix = false;
      tr.changes.iterChangedRanges((_fromA, _toA, fromB) => {
        if (fromB <= prefixEnd) {
          changedPrefix = true;
        }
      });

      if (!oldWasHeading || changedPrefix || prev === headLine.number) {
        return headLine.number;
      }
      return null;
    }

    if (tr.selection && prev !== null) {
      const headLineNum = tr.state.doc.lineAt(tr.state.selection.main.head).number;
      if (headLineNum !== prev) {
        return null;
      }
    }

    return prev;
  },
});

interface TextSpan {
  from: number;
  to: number;
}

function strictlyOverlapsAny(
  from: number,
  to: number,
  spans: TextSpan[]
): boolean {
  return spans.some((s) => from < s.to && to > s.from);
}

function containedInAny(
  from: number,
  to: number,
  spans: TextSpan[]
): boolean {
  return spans.some((s) => from >= s.from && to <= s.to);
}

function marksOverlapAny(
  marks: { from: number; to: number }[],
  spans: TextSpan[]
): boolean {
  return marks.some((m) => strictlyOverlapsAny(m.from, m.to, spans));
}

function selectionTouchesRange(
  state: EditorState,
  from: number,
  to: number
): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

function pushMark(
  decos: Range<Decoration>[],
  from: number,
  to: number,
  className: string
): void {
  if (from < to) {
    decos.push(Decoration.mark({ class: className }).range(from, to));
  }
}

function pushReplace(
  decos: Range<Decoration>[],
  doc: EditorState["doc"],
  from: number,
  to: number,
  spec: Parameters<typeof Decoration.replace>[0] = {}
): void {
  if (from < to && doc.lineAt(from).number === doc.lineAt(to).number) {
    decos.push(Decoration.replace(spec).range(from, to));
  }
}

function buildLivePreviewDecorations(view: EditorView): DecorationSet {
  const state = view.state;
  const doc = state.doc;
  const pendingHeadingLine = state.field(pendingHeadingLineField, false) ?? null;

  const decos: Range<Decoration>[] = [];
  const skipInlineSpans: TextSpan[] = [];
  const codeSpans: TextSpan[] = [];
  const mathReplacedSpans: TextSpan[] = [];

  // Exclude display math blocks ($$...$$) handled by blockDecorations
  const displayMath = findDisplayMathBlocks(state);
  for (const mb of displayMath) {
    skipInlineSpans.push({ from: mb.from, to: mb.to });
  }

  const tree = syntaxTree(state);

  // First pass: collect fenced code, tables, standalone images, and inline code spans
  tree.iterate({
    enter(node) {
      if (node.name === "FencedCode") {
        skipInlineSpans.push({ from: node.from, to: node.to });
        const firstLine = doc.lineAt(node.from);
        const fenceMatch = firstLine.text.match(/^\s{0,3}(`{3,}|~{3,})\s*(.*)$/);
        const lang = (fenceMatch?.[2] ?? "").trim().split(/\s+/)[0];
        if (lang.toLowerCase() === "mermaid") {
          return false;
        }

        const endLine = doc.lineAt(node.to);
        const hasClosingFence =
          endLine.number > firstLine.number &&
          /^\s{0,3}(`{3,}|~{3,})\s*$/.test(endLine.text);
        const lastContentLineNum = hasClosingFence
          ? endLine.number - 1
          : endLine.number;

        const codeLines: string[] = [];
        for (let ln = firstLine.number + 1; ln <= lastContentLineNum; ln++) {
          codeLines.push(doc.line(ln).text);
        }
        const rawCode = codeLines.join("\n");

        for (let ln = firstLine.number; ln <= endLine.number; ln++) {
          const line = doc.line(ln);
          const classes = ["cm-md-code-line"];
          if (ln === firstLine.number) classes.push("cm-md-code-first");
          if (ln === endLine.number) classes.push("cm-md-code-last");

          if (
            ln === firstLine.number &&
            !selectionTouchesRange(state, line.from, line.to)
          ) {
            decos.push(
              Decoration.line({ class: classes.join(" ") }).range(line.from)
            );
            pushReplace(decos, doc, line.from, line.to, {
              widget: new CodeFenceHeaderWidget(lang, rawCode),
            });
          } else if (
            hasClosingFence &&
            ln === endLine.number &&
            !selectionTouchesRange(state, line.from, line.to)
          ) {
            classes.push("cm-md-code-fence-collapsed");
            decos.push(
              Decoration.line({ class: classes.join(" ") }).range(line.from)
            );
            pushReplace(decos, doc, line.from, line.to);
          } else {
            decos.push(
              Decoration.line({ class: classes.join(" ") }).range(line.from)
            );
            if (
              ln === firstLine.number ||
              (hasClosingFence && ln === endLine.number)
            ) {
              pushMark(decos, line.from, line.to, "cm-md-meta");
            }
          }
        }
        return false;
      }

      if (node.name === "CodeBlock" || node.name === "Table") {
        skipInlineSpans.push({ from: node.from, to: node.to });
        return false;
      }

      if (node.name === "InlineCode") {
        codeSpans.push({ from: node.from, to: node.to });
      }

      if (node.name === "Image") {
        const line = doc.lineAt(node.from);
        if (/^\s*!\[([^\]]*)\]\(([^)\n]+)\)\s*$/.test(line.text)) {
          skipInlineSpans.push({ from: line.from, to: line.to });
          return false;
        }
      }

      return undefined;
    },
  });

  // Second pass: scan visible lines for inline $...$ math outside code/table/display math
  const processedMathLines = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    let ln = doc.lineAt(from).number;
    const endLn = doc.lineAt(to).number;
    for (; ln <= endLn; ln++) {
      if (processedMathLines.has(ln)) continue;
      processedMathLines.add(ln);

      const line = doc.line(ln);
      if (strictlyOverlapsAny(line.from, line.to, skipInlineSpans)) continue;

      const inlineMathRe = /\$(?!\s)([^$\n]+?)(?<!\s)\$/g;
      let match: RegExpExecArray | null;
      while ((match = inlineMathRe.exec(line.text)) !== null) {
        const mFrom = line.from + match.index;
        const mTo = mFrom + match[0].length;
        // Skip escaped opening `$`
        if (match.index > 0 && line.text[match.index - 1] === "\\") continue;
        // Skip currency patterns like $100... followed by digit
        const nextChar = line.text[match.index + match[0].length] ?? "";
        if (/\d/.test(nextChar)) continue;
        if (strictlyOverlapsAny(mFrom, mTo, codeSpans)) continue;

        const tex = match[1];
        if (selectionTouchesRange(state, mFrom, mTo)) {
          pushMark(decos, mFrom, mFrom + 1, "cm-md-meta");
          pushMark(decos, mFrom + 1, mTo - 1, "cm-md-math-source");
          pushMark(decos, mTo - 1, mTo, "cm-md-meta");
        } else {
          mathReplacedSpans.push({ from: mFrom, to: mTo });
          pushReplace(decos, doc, mFrom, mTo, {
            widget: new InlineMathWidget(tex),
          });
        }
      }
    }
  }

  // Third pass: iterate visible AST nodes for Typora-style live preview
  const styledBlockquoteLines = new Set<number>();
  const taskListItemLines = new Set<number>();
  const seenDecoNodes = new Set<string>();

  // Pre-collect Task lines so BulletList ListMark on task items hides cleanly
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name === "Task") {
          taskListItemLines.add(doc.lineAt(node.from).number);
        }
      },
    });
  }

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (
          node.name === "FencedCode" ||
          node.name === "Table" ||
          node.name === "CodeBlock"
        ) {
          return false;
        }

        if (
          containedInAny(node.from, node.to, skipInlineSpans) ||
          containedInAny(node.from, node.to, mathReplacedSpans)
        ) {
          return false;
        }

        const nodeKey = `${node.name}:${node.from}:${node.to}`;
        if (seenDecoNodes.has(nodeKey)) {
          return undefined;
        }
        seenDecoNodes.add(nodeKey);

        // ATX Headings (Typora semantics: show muted `#` only while pending/creating, keep hidden once committed)
        if (node.name.startsWith("ATXHeading")) {
          const level = Number(node.name.slice("ATXHeading".length)) || 1;
          const line = doc.lineAt(node.from);
          decos.push(
            Decoration.line({ class: `cm-md-h cm-md-h${level}` }).range(
              line.from
            )
          );

          const mark = node.node.getChild("HeaderMark");
          if (mark) {
            let hideTo = mark.to;
            while (
              hideTo < line.to &&
              doc.sliceString(hideTo, hideTo + 1) === " "
            ) {
              hideTo += 1;
            }
            if (strictlyOverlapsAny(line.from, hideTo, skipInlineSpans)) {
              return undefined;
            }
            const isPending = pendingHeadingLine === line.number;
            const onlyHashes = hideTo >= line.to;
            if (isPending || onlyHashes) {
              pushMark(decos, line.from, hideTo, "cm-md-meta cm-md-heading-mark");
            } else {
              pushReplace(decos, doc, line.from, hideTo);
            }
          }
          return undefined;
        }

        // Horizontal Rule
        if (node.name === "HorizontalRule") {
          const line = doc.lineAt(node.from);
          if (strictlyOverlapsAny(line.from, line.to, skipInlineSpans)) {
            return false;
          }
          if (selectionTouchesRange(state, line.from, line.to)) {
            pushMark(decos, line.from, line.to, "cm-md-meta");
          } else {
            pushReplace(decos, doc, line.from, line.to, {
              widget: new HrWidget(),
            });
          }
          return false;
        }

        // QuoteMark styling + hiding (only lines with an actual `>` marker are styled as blockquotes)
        if (node.name === "QuoteMark") {
          if (strictlyOverlapsAny(node.from, node.to, skipInlineSpans)) {
            return false;
          }
          const line = doc.lineAt(node.from);
          if (!styledBlockquoteLines.has(line.number)) {
            styledBlockquoteLines.add(line.number);
            decos.push(
              Decoration.line({ class: "cm-md-quote-line" }).range(line.from)
            );
          }
          const afterMark =
            doc.sliceString(node.to, node.to + 1) === " "
              ? node.to + 1
              : node.to;
          if (
            selectionTouchesRange(state, node.from, afterMark) ||
            afterMark >= line.to
          ) {
            pushMark(decos, node.from, afterMark, "cm-md-meta");
          } else {
            pushReplace(decos, doc, node.from, afterMark);
          }
          return false;
        }

        // Task list checkbox & done strikethrough
        if (node.name === "TaskMarker") {
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            strictlyOverlapsAny(node.from, node.to, mathReplacedSpans)
          ) {
            return false;
          }
          const line = doc.lineAt(node.from);
          const text = doc.sliceString(node.from, node.to);
          const checked = text.toLowerCase() === "[x]";
          if (selectionTouchesRange(state, node.from, node.to)) {
            pushMark(decos, node.from, node.to, "cm-md-meta");
          } else {
            pushReplace(decos, doc, node.from, node.to, {
              widget: new CheckboxWidget(checked),
            });
          }
          const textStart = node.to + 1;
          if (checked && textStart < line.to) {
            pushMark(decos, textStart, line.to, "cm-md-task-done");
          }
          return false;
        }

        // Unordered list bullets (`-`, `*`, `+`)
        if (node.name === "ListMark") {
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            strictlyOverlapsAny(node.from, node.to, mathReplacedSpans)
          ) {
            return false;
          }
          const line = doc.lineAt(node.from);
          const markText = doc.sliceString(node.from, node.to);
          const isBullet = markText === "-" || markText === "*" || markText === "+";
          if (isBullet) {
            if (taskListItemLines.has(line.number)) {
              const hideTo =
                doc.sliceString(node.to, node.to + 1) === " "
                  ? node.to + 1
                  : node.to;
              if (selectionTouchesRange(state, node.from, node.to)) {
                pushMark(decos, node.from, hideTo, "cm-md-meta");
              } else {
                pushReplace(decos, doc, node.from, hideTo);
              }
            } else if (!selectionTouchesRange(state, node.from, node.to)) {
              pushReplace(decos, doc, node.from, node.to, {
                widget: new BulletWidget(),
              });
            } else {
              pushMark(decos, node.from, node.to, "cm-md-meta");
            }
          } else {
            // Ordered list numbers (`1.`)
            pushMark(decos, node.from, node.to, "cm-md-list-num");
          }
          return false;
        }

        // Inline StrongEmphasis (`**text**` / `__text__`)
        if (node.name === "StrongEmphasis") {
          const marks = node.node.getChildren("EmphasisMark");
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            marksOverlapAny(marks, mathReplacedSpans)
          ) {
            return undefined;
          }
          const touched = selectionTouchesRange(state, node.from, node.to);
          const innerFrom = marks[0]?.to ?? node.from;
          const innerTo = marks[marks.length - 1]?.from ?? node.to;
          pushMark(decos, innerFrom, innerTo, "cm-md-strong");
          for (const m of marks) {
            if (touched) {
              pushMark(decos, m.from, m.to, "cm-md-meta");
            } else {
              pushReplace(decos, doc, m.from, m.to);
            }
          }
          return undefined;
        }

        // Inline Emphasis (`*text*` / `_text_`)
        if (node.name === "Emphasis") {
          const marks = node.node.getChildren("EmphasisMark");
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            marksOverlapAny(marks, mathReplacedSpans)
          ) {
            return undefined;
          }
          const touched = selectionTouchesRange(state, node.from, node.to);
          const innerFrom = marks[0]?.to ?? node.from;
          const innerTo = marks[marks.length - 1]?.from ?? node.to;
          pushMark(decos, innerFrom, innerTo, "cm-md-em");
          for (const m of marks) {
            if (touched) {
              pushMark(decos, m.from, m.to, "cm-md-meta");
            } else {
              pushReplace(decos, doc, m.from, m.to);
            }
          }
          return undefined;
        }

        // Inline Strikethrough (`~~text~~`)
        if (node.name === "Strikethrough") {
          const marks = node.node.getChildren("StrikethroughMark");
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            marksOverlapAny(marks, mathReplacedSpans)
          ) {
            return undefined;
          }
          const touched = selectionTouchesRange(state, node.from, node.to);
          const innerFrom = marks[0]?.to ?? node.from;
          const innerTo = marks[marks.length - 1]?.from ?? node.to;
          pushMark(decos, innerFrom, innerTo, "cm-md-strike");
          for (const m of marks) {
            if (touched) {
              pushMark(decos, m.from, m.to, "cm-md-meta");
            } else {
              pushReplace(decos, doc, m.from, m.to);
            }
          }
          return undefined;
        }

        // Inline Code (`` `code` ``)
        if (node.name === "InlineCode") {
          const marks = node.node.getChildren("CodeMark");
          if (
            strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
            marksOverlapAny(marks, mathReplacedSpans)
          ) {
            return false;
          }
          const touched = selectionTouchesRange(state, node.from, node.to);
          const innerFrom = marks[0]?.to ?? node.from;
          const innerTo = marks[marks.length - 1]?.from ?? node.to;
          pushMark(decos, innerFrom, innerTo, "cm-md-inline-code");
          for (const m of marks) {
            if (touched) {
              pushMark(decos, m.from, m.to, "cm-md-meta");
            } else {
              pushReplace(decos, doc, m.from, m.to);
            }
          }
          return false;
        }

        // Inline Links (`[text](url)`)
        if (node.name === "Link") {
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 2) {
            if (
              strictlyOverlapsAny(node.from, node.to, skipInlineSpans) ||
              strictlyOverlapsAny(marks[0].from, marks[0].to, mathReplacedSpans) ||
              strictlyOverlapsAny(marks[1].from, node.to, mathReplacedSpans)
            ) {
              return undefined;
            }
            const touched = selectionTouchesRange(state, node.from, node.to);
            const textFrom = marks[0].to;
            const textTo = marks[1].from;
            pushMark(decos, textFrom, textTo, "cm-md-link");
            if (touched) {
              pushMark(decos, marks[0].from, marks[0].to, "cm-md-meta");
              pushMark(decos, marks[1].from, node.to, "cm-md-meta");
            } else {
              pushReplace(decos, doc, marks[0].from, marks[0].to);
              pushReplace(decos, doc, marks[1].from, node.to);
            }
          }
          return undefined;
        }

        return undefined;
      },
    });
  }

  return Decoration.set(decos, true);
}

export const livePreviewPlugin: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      try {
        this.decorations = buildLivePreviewDecorations(view);
      } catch (err) {
        console.error("livePreviewPlugin error:", err);
        this.decorations = Decoration.none;
      }
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(setPendingHeadingLineEffect))
        )
      ) {
        try {
          this.decorations = buildLivePreviewDecorations(update.view);
        } catch (err) {
          console.error("livePreviewPlugin error:", err);
        }
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  }
);
