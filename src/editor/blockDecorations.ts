import { syntaxTree } from "@codemirror/language";
import {
  type EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import type { ThemeMode } from "../types";
import {
  rawTablePosField,
  setRawTablePosEffect,
  TableWidget,
} from "./tableWidget";
import {
  BlockMathWidget,
  ImageWidget,
  MermaidWidget,
} from "./widgets";

export interface BlockDecorationContext {
  theme: ThemeMode;
  notePath: string | null;
  workspaceRoot: string;
  sourceMode: boolean;
}

export const refreshBlockDecorationsEffect = StateEffect.define<null>();

interface DecoEntry {
  from: number;
  to: number;
  deco: Decoration;
  isReplace: boolean;
}

interface TextRange {
  from: number;
  to: number;
}

function rangesOverlap(aFrom: number, aTo: number, list: TextRange[]): boolean {
  return list.some((r) => aFrom <= r.to && aTo >= r.from);
}

function selectionTouches(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

export interface MathBlockSpan {
  from: number;
  to: number;
  tex: string;
}

export function findDisplayMathBlocks(state: EditorState): MathBlockSpan[] {
  const doc = state.doc;
  const blocks: MathBlockSpan[] = [];
  let inCodeFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  let mathOpenFrom = -1;
  let mathOpenLineNum = -1;

  for (let lineNum = 1; lineNum <= doc.lines; lineNum++) {
    const line = doc.line(lineNum);
    const text = line.text;

    if (mathOpenFrom === -1) {
      const fenceMatch = text.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!inCodeFence) {
          inCodeFence = true;
          fenceChar = marker[0];
          fenceLen = marker.length;
        } else if (
          marker[0] === fenceChar &&
          marker.length >= fenceLen &&
          text.slice(fenceMatch[0].length).trim().length === 0
        ) {
          inCodeFence = false;
          fenceChar = "";
          fenceLen = 0;
        }
        continue;
      }
      if (inCodeFence) continue;

      const singleLineMatch = text.match(/^\s*\$\$(.+?)\$\$\s*$/);
      if (singleLineMatch) {
        blocks.push({
          from: line.from,
          to: line.to,
          tex: singleLineMatch[1].trim(),
        });
        continue;
      }

      if (/^\s*\$\$\s*$/.test(text)) {
        mathOpenFrom = line.from;
        mathOpenLineNum = lineNum;
      }
    } else if (/^\s*\$\$\s*$/.test(text)) {
      const innerLines: string[] = [];
      for (let k = mathOpenLineNum + 1; k < lineNum; k++) {
        innerLines.push(doc.line(k).text);
      }
      blocks.push({
        from: mathOpenFrom,
        to: line.to,
        tex: innerLines.join("\n"),
      });
      mathOpenFrom = -1;
      mathOpenLineNum = -1;
    }
  }

  return blocks;
}

function parseMarkdownImageLine(
  lineText: string
): { alt: string; src: string } | null {
  const match = lineText.match(/^\s*!\[([^\]]*)\]\(([^)\n]+)\)\s*$/);
  if (!match) return null;
  const alt = match[1];
  let rawTarget = match[2].trim();
  // Strip optional title like `./img.png "title"` or `<./img with spaces.png>`
  if (rawTarget.startsWith("<") && rawTarget.includes(">")) {
    rawTarget = rawTarget.slice(1, rawTarget.indexOf(">"));
  } else {
    const titleMatch = rawTarget.match(/^(\S+)(?:\s+["'(].*["')])?\s*$/);
    if (titleMatch) {
      rawTarget = titleMatch[1];
    }
  }
  if (!rawTarget) return null;
  return { alt, src: rawTarget };
}

function buildBlockDecorations(
  state: EditorState,
  ctx: BlockDecorationContext
): DecorationSet {
  if (ctx.sourceMode) {
    return Decoration.none;
  }

  const entries: DecoEntry[] = [];
  const occupied: TextRange[] = [];

  // 1. Display Math blocks ($$ ... $$)
  const mathBlocks = findDisplayMathBlocks(state);
  for (const mb of mathBlocks) {
    occupied.push({ from: mb.from, to: mb.to });
    if (selectionTouches(state, mb.from, mb.to)) {
      entries.push({
        from: mb.to,
        to: mb.to,
        deco: Decoration.widget({
          widget: new BlockMathWidget(mb.tex, true),
          side: 1,
          block: true,
        }),
        isReplace: false,
      });
    } else {
      entries.push({
        from: mb.from,
        to: mb.to,
        deco: Decoration.replace({
          widget: new BlockMathWidget(mb.tex, false),
          block: true,
        }),
        isReplace: true,
      });
    }
  }

  // 2. Mermaid code fences and GFM Tables from Lezer syntaxTree
  const tree = syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (node.name === "FencedCode") {
        if (rangesOverlap(node.from, node.to, occupied)) return false;
        const firstLine = state.doc.lineAt(node.from);
        const fenceMatch = firstLine.text.match(/^\s{0,3}(`{3,}|~{3,})\s*(.*)$/);
        const lang = (fenceMatch?.[2] ?? "").trim().split(/\s+/)[0].toLowerCase();

        if (lang === "mermaid") {
          occupied.push({ from: node.from, to: node.to });
          const endLine = state.doc.lineAt(node.to);
          const hasClosingFence =
            endLine.number > firstLine.number &&
            /^\s{0,3}(`{3,}|~{3,})\s*$/.test(endLine.text);
          const lastContentLineNum = hasClosingFence
            ? endLine.number - 1
            : endLine.number;
          const codeLines: string[] = [];
          for (let ln = firstLine.number + 1; ln <= lastContentLineNum; ln++) {
            codeLines.push(state.doc.line(ln).text);
          }
          const code = codeLines.join("\n");

          if (selectionTouches(state, node.from, node.to)) {
            entries.push({
              from: node.to,
              to: node.to,
              deco: Decoration.widget({
                widget: new MermaidWidget(code, ctx.theme, true),
                side: 1,
                block: true,
              }),
              isReplace: false,
            });
          } else {
            entries.push({
              from: node.from,
              to: node.to,
              deco: Decoration.replace({
                widget: new MermaidWidget(code, ctx.theme, false),
                block: true,
              }),
              isReplace: true,
            });
          }
          return false;
        }

        // Record non-mermaid fenced code so standalone image check skips inside code
        occupied.push({ from: node.from, to: node.to });
        return false;
      }

      if (node.name === "Table") {
        if (rangesOverlap(node.from, node.to, occupied)) return false;
        occupied.push({ from: node.from, to: node.to });
        const rawPos = state.field(rawTablePosField, false) ?? null;
        const showRaw =
          rawPos !== null &&
          rawPos >= node.from &&
          rawPos <= node.to &&
          selectionTouches(state, node.from, node.to);
        if (!showRaw) {
          const tableMd = state.sliceDoc(node.from, node.to);
          entries.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({
              widget: new TableWidget(tableMd),
              block: true,
            }),
            isReplace: true,
          });
        }
        return false;
      }

      if (node.name === "Image") {
        const line = state.doc.lineAt(node.from);
        if (rangesOverlap(line.from, line.to, occupied)) return false;
        const parsed = parseMarkdownImageLine(line.text);
        if (!parsed) return false;
        occupied.push({ from: line.from, to: line.to });

        if (selectionTouches(state, line.from, line.to)) {
          entries.push({
            from: line.to,
            to: line.to,
            deco: Decoration.widget({
              widget: new ImageWidget(
                parsed.alt,
                parsed.src,
                ctx.notePath,
                ctx.workspaceRoot,
                true
              ),
              side: 1,
              block: true,
            }),
            isReplace: false,
          });
        } else {
          entries.push({
            from: line.from,
            to: line.to,
            deco: Decoration.replace({
              widget: new ImageWidget(
                parsed.alt,
                parsed.src,
                ctx.notePath,
                ctx.workspaceRoot,
                false
              ),
              block: true,
            }),
            isReplace: true,
          });
        }
        return false;
      }

      return undefined;
    },
  });

  // Sort strictly by `from`, then `startSide`, and drop any invalid overlapping replace
  entries.sort(
    (a, b) => a.from - b.from || a.deco.startSide - b.deco.startSide
  );

  const builder = new RangeSetBuilder<Decoration>();
  let lastTo = -1;
  for (const item of entries) {
    if (item.isReplace && item.from >= item.to) continue;
    if (item.from < lastTo) continue;
    builder.add(item.from, item.to, item.deco);
    lastTo = item.isReplace ? item.to : item.from;
  }

  return builder.finish();
}

export function createBlockDecorationsField(
  getContext: () => BlockDecorationContext
): StateField<DecorationSet> {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildBlockDecorations(state, getContext());
    },
    update(prev, tr) {
      const forceRefresh = tr.effects.some(
        (e) =>
          e.is(refreshBlockDecorationsEffect) || e.is(setRawTablePosEffect)
      );
      if (
        forceRefresh ||
        tr.docChanged ||
        tr.selection !== undefined ||
        syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ) {
        return buildBlockDecorations(tr.state, getContext());
      }
      return prev;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}
