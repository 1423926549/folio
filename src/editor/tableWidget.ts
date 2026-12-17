import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import katex from "katex";

export type AlignType = "left" | "center" | "right";

export interface TableModel {
  headers: string[];
  alignments: AlignType[];
  rows: string[][];
}

export const setRawTablePosEffect = StateEffect.define<number | null>();

export const rawTablePosField = StateField.define<number | null>({
  create() {
    return null;
  },
  update(prev, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setRawTablePosEffect)) {
        return effect.value;
      }
    }
    if (prev === null) return null;

    let mapped = prev;
    if (tr.docChanged) {
      mapped = tr.changes.mapPos(prev, 1);
    }

    // Auto-exit raw table view when selection moves outside that Table AST node
    if (tr.selection || tr.docChanged) {
      const tree = syntaxTree(tr.state);
      let tableNode: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(
        Math.min(tr.state.doc.length, mapped),
        1
      );
      while (tableNode && tableNode.name !== "Table") {
        tableNode = tableNode.parent;
      }
      if (!tableNode) {
        return null;
      }
      const touches = tr.state.selection.ranges.some(
        (r) => r.from <= tableNode!.to && r.to >= tableNode!.from
      );
      if (!touches) {
        return null;
      }
      return tableNode.from;
    }

    return mapped;
  },
});

interface PendingCellFocus {
  tableFrom: number;
  row: number; // 0 = header, 1..N = body rows
  col: number;
  selectAll: boolean;
  expiresAt: number;
}

const pendingCellFocusMap = new WeakMap<EditorView, PendingCellFocus>();
const activeFlushCallbacks = new Set<() => void>();

export function requestTableCellFocus(
  view: EditorView,
  tableFrom: number,
  row: number,
  col: number,
  selectAll = false
): void {
  pendingCellFocusMap.set(view, {
    tableFrom,
    row,
    col,
    selectAll,
    expiresAt: Date.now() + 2000,
  });
}

export function flushActiveTableEdits(): void {
  for (const fn of Array.from(activeFlushCallbacks)) {
    fn();
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineCellHtml(cellText: string): string {
  const placeholders: string[] = [];

  // Preserve `<br>` / `<br/>` line breaks inside cells
  let text = cellText.replace(/<br\s*\/?>/gi, () => {
    const idx = placeholders.length;
    placeholders.push("<br>");
    return `\u0000P${idx}\u0000`;
  });

  // Preserve inline code pills
  text = text.replace(/`([^`]+)`/g, (_, code: string) => {
    const idx = placeholders.length;
    placeholders.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000P${idx}\u0000`;
  });

  // Preserve inline KaTeX math
  text = text.replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (_, tex: string) => {
    const idx = placeholders.length;
    try {
      placeholders.push(
        katex.renderToString(tex, { displayMode: false, throwOnError: false })
      );
    } catch {
      placeholders.push(escapeHtml(`$${tex}$`));
    }
    return `\u0000P${idx}\u0000`;
  });

  let html = escapeHtml(text);
  html = html
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span class="cm-md-link">$1</span>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");

  html = html.replace(/\u0000P(\d+)\u0000/g, (_, idxStr: string) => {
    return placeholders[Number(idxStr)] ?? "";
  });
  return html;
}

export function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length) {
      current += trimmed[i + 1];
      i += 1;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseAlignments(delimLine: string): AlignType[] {
  return splitTableCells(delimLine).map((cell) => {
    const cleaned = cell.trim();
    const left = cleaned.startsWith(":");
    const right = cleaned.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function escapeCellForMarkdown(raw: string): string {
  const singleLine = raw.replace(/\r?\n/g, "<br>").trim();
  let out = "";
  let inCode = false;
  for (let i = 0; i < singleLine.length; i++) {
    const ch = singleLine[i];
    if (ch === "\\") {
      if (i + 1 < singleLine.length) {
        out += ch + singleLine[i + 1];
        i += 1;
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      out += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      out += "\\|";
      continue;
    }
    out += ch;
  }
  return out;
}

export function parseMarkdownTable(markdown: string): TableModel | null {
  const lines = markdown
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;

  const rawHeaders = splitTableCells(lines[0]);
  const rawAligns = parseAlignments(lines[1]);
  const rawRows = lines.slice(2).map(splitTableCells);

  const colCount = Math.max(
    1,
    rawHeaders.length,
    rawAligns.length,
    ...rawRows.map((r) => r.length)
  );

  const headers = Array.from({ length: colCount }, (_, i) => rawHeaders[i] ?? "");
  const alignments: AlignType[] = Array.from(
    { length: colCount },
    (_, i) => rawAligns[i] ?? "left"
  );
  const rows = rawRows.map((r) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? "")
  );

  return { headers, alignments, rows };
}

export function serializeMarkdownTable(model: TableModel): string {
  const colCount = Math.max(1, model.headers.length);
  const formatRow = (cells: string[]) => {
    const padded = Array.from({ length: colCount }, (_, i) =>
      escapeCellForMarkdown(cells[i] ?? "")
    );
    return `| ${padded.join(" | ")} |`;
  };
  const delimRow = `| ${Array.from({ length: colCount }, (_, i) => {
    const a = model.alignments[i] ?? "left";
    if (a === "center") return ":---:";
    if (a === "right") return "---:";
    return "---";
  }).join(" | ")} |`;

  const lines = [formatRow(model.headers), delimRow];
  for (const row of model.rows) {
    lines.push(formatRow(row));
  }
  return lines.join("\n");
}

function findTableNodeRange(
  view: EditorView,
  wrap: HTMLElement
): { from: number; to: number } | null {
  if (!wrap.isConnected) return null;
  let pos: number;
  try {
    pos = view.posAtDOM(wrap);
  } catch {
    return null;
  }

  const tree = syntaxTree(view.state);
  const candidates = [
    tree.resolveInner(pos, 1),
    tree.resolveInner(Math.min(view.state.doc.length, pos + 1), -1),
    tree.resolveInner(Math.max(0, pos - 1), 1),
  ];

  for (const candidate of candidates) {
    let cur: ReturnType<typeof tree.resolveInner> | null = candidate;
    while (cur) {
      if (cur.name === "Table") {
        return { from: cur.from, to: cur.to };
      }
      cur = cur.parent;
    }
  }

  return null;
}

// SVG icons (compact 14x14) for the floating table toolbar
const ICON_ROW_ABOVE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2" y="7" width="12" height="7" rx="1.2"/><path d="M2 10.5h12M8 1.5v4M6 3.5h4"/></svg>`;
const ICON_ROW_BELOW = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2" y="2" width="12" height="7" rx="1.2"/><path d="M2 5.5h12M8 10.5v4M6 12.5h4"/></svg>`;
const ICON_ROW_DEL = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2" y="2.5" width="12" height="11" rx="1.2"/><path d="M2 6h12M2 10h12M6 8h4"/></svg>`;
const ICON_COL_LEFT = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="7" y="2" width="7" height="12" rx="1.2"/><path d="M10.5 2v12M1.5 8h4M3.5 6v4"/></svg>`;
const ICON_COL_RIGHT = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2" y="2" width="7" height="12" rx="1.2"/><path d="M5.5 2v12M10.5 8h4M12.5 6v4"/></svg>`;
const ICON_COL_DEL = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2.5" y="2" width="11" height="12" rx="1.2"/><path d="M6 2v12M10 2v12M7.2 8h1.6"/></svg>`;
const ICON_ALIGN_L = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 4h11M2.5 8h7M2.5 12h9"/></svg>`;
const ICON_ALIGN_C = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 4h11M4.5 8h7M3.5 12h9"/></svg>`;
const ICON_ALIGN_R = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 4h11M6.5 8h7M4.5 12h9"/></svg>`;
const ICON_SOURCE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>`;

export class TableWidget extends WidgetType {
  constructor(readonly markdown: string) {
    super();
  }

  eq(other: TableWidget): boolean {
    return other.markdown === this.markdown;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-table-wrap";

    const parsed = parseMarkdownTable(this.markdown);
    if (!parsed) {
      wrap.textContent = this.markdown;
      return wrap;
    }

    const model: TableModel = {
      headers: [...parsed.headers],
      alignments: [...parsed.alignments],
      rows: parsed.rows.map((r) => [...r]),
    };

    let activeRow = -1;
    let activeCol = -1;
    let lastCol = 0;
    let lastRow = 0;
    let activeTextarea: HTMLTextAreaElement | null = null;
    let activeCellEl: HTMLTableCellElement | null = null;
    let isTransitioningCell = false;

    const toolbar = document.createElement("div");
    toolbar.className = "cm-md-table-toolbar";

    const table = document.createElement("table");
    table.className = "cm-md-table";

    const cellElements: HTMLTableCellElement[][] = [];

    const readCellValue = (row: number, col: number): string => {
      if (row === 0) return model.headers[col] ?? "";
      return model.rows[row - 1]?.[col] ?? "";
    };

    const writeCellValue = (row: number, col: number, val: string): void => {
      if (row === 0) {
        model.headers[col] = val;
      } else if (model.rows[row - 1]) {
        model.rows[row - 1][col] = val;
      }
    };

    const totalRowCount = () => 1 + model.rows.length;
    const totalColCount = () => model.headers.length;

    const getRangeOrFallback = (): { from: number; to: number } | null =>
      findTableNodeRange(view, wrap);

    const commitModelToDoc = (
      nextFocus?: { row: number; col: number; selectAll?: boolean },
      nextCursorPosAfterDelete?: number
    ): boolean => {
      const range = getRangeOrFallback();
      if (!range) return false;
      const nextMarkdown = serializeMarkdownTable(model);
      if (nextMarkdown === this.markdown) {
        return false;
      }
      if (nextFocus) {
        requestTableCellFocus(
          view,
          range.from,
          nextFocus.row,
          nextFocus.col,
          Boolean(nextFocus.selectAll)
        );
      }
      isTransitioningCell = true;
      try {
        activeFlushCallbacks.delete(flushCurrentCell);
        view.dispatch({
          changes: { from: range.from, to: range.to, insert: nextMarkdown },
          ...(nextCursorPosAfterDelete !== undefined
            ? { selection: { anchor: nextCursorPosAfterDelete } }
            : {}),
        });
      } finally {
        isTransitioningCell = false;
      }
      return true;
    };

    const restoreRenderedCell = () => {
      if (!activeCellEl || activeRow < 0 || activeCol < 0) return;
      const cellEl = activeCellEl;
      const row = activeRow;
      const col = activeCol;
      activeCellEl = null;
      activeTextarea = null;
      activeRow = -1;
      activeCol = -1;
      wrap.classList.remove("is-editing");
      cellEl.classList.remove("is-active-cell");
      isTransitioningCell = true;
      try {
        activeFlushCallbacks.delete(flushCurrentCell);
        cellEl.innerHTML = renderInlineCellHtml(readCellValue(row, col));
      } finally {
        isTransitioningCell = false;
      }
    };

    const commitActiveDraftIntoModel = (): boolean => {
      if (!activeTextarea || activeRow < 0 || activeCol < 0) return false;
      const draft = activeTextarea.value.replace(/\r?\n/g, "<br>");
      const prev = readCellValue(activeRow, activeCol);
      if (draft !== prev) {
        writeCellValue(activeRow, activeCol, draft);
        return true;
      }
      return false;
    };

    const flushCurrentCell = () => {
      if (!wrap.isConnected) {
        activeFlushCallbacks.delete(flushCurrentCell);
        return;
      }
      if (!activeTextarea || activeRow < 0 || activeCol < 0) return;
      const curRow = activeRow;
      const curCol = activeCol;
      commitActiveDraftIntoModel();
      if (serializeMarkdownTable(model) !== this.markdown) {
        commitModelToDoc({ row: curRow, col: curCol });
      }
    };

    const syncToolbarState = () => {
      const targetRow = activeRow >= 0 ? activeRow : lastRow;
      const targetCol = activeCol >= 0 ? activeCol : lastCol;
      const align = model.alignments[targetCol] ?? "left";
      toolbar
        .querySelectorAll<HTMLButtonElement>("[data-table-action]")
        .forEach((btn) => {
          const action = btn.dataset.tableAction;
          if (action === "del-row") {
            btn.disabled = targetRow <= 0 || model.rows.length <= 0;
          } else if (action === "del-col") {
            btn.disabled = totalColCount() <= 1;
          } else if (action === "align-left") {
            btn.classList.toggle("is-active", align === "left");
          } else if (action === "align-center") {
            btn.classList.toggle("is-active", align === "center");
          } else if (action === "align-right") {
            btn.classList.toggle("is-active", align === "right");
          }
        });
    };

    const openCellEditor = (
      row: number,
      col: number,
      selectAll = false
    ): void => {
      if (
        row < 0 ||
        row >= totalRowCount() ||
        col < 0 ||
        col >= totalColCount()
      ) {
        return;
      }
      if (activeRow === row && activeCol === col && activeTextarea) {
        activeTextarea.focus();
        return;
      }

      if (activeTextarea) {
        commitActiveDraftIntoModel();
        if (serializeMarkdownTable(model) !== this.markdown) {
          if (commitModelToDoc({ row, col, selectAll })) {
            return;
          }
        }
        restoreRenderedCell();
      }

      const cellEl = cellElements[row]?.[col];
      if (!cellEl) return;

      activeRow = row;
      activeCol = col;
      lastRow = row;
      lastCol = col;
      activeCellEl = cellEl;
      wrap.classList.add("is-editing");
      cellEl.classList.add("is-active-cell");
      syncToolbarState();

      const ta = document.createElement("textarea");
      ta.className = "cm-md-table-cell-input";
      ta.rows = 1;
      ta.value = readCellValue(row, col);
      ta.setAttribute(
        "aria-label",
        `编辑第 ${row === 0 ? "表头" : row} 行第 ${col + 1} 列`
      );

      const resizeTextarea = () => {
        ta.style.height = "auto";
        ta.style.height = `${Math.max(22, ta.scrollHeight)}px`;
      };

      activeTextarea = ta;
      cellEl.textContent = "";
      cellEl.appendChild(ta);
      resizeTextarea();

      activeFlushCallbacks.add(flushCurrentCell);

      ta.addEventListener("input", () => {
        resizeTextarea();
      });

      ta.addEventListener("keydown", (e) => {
        if (e.isComposing) return;

        if (e.key === "Tab") {
          e.preventDefault();
          e.stopPropagation();
          const curRow = activeRow;
          const curCol = activeCol;
          const maxCol = totalColCount() - 1;
          const maxRow = totalRowCount() - 1;
          commitActiveDraftIntoModel();

          let nextRow = curRow;
          let nextCol = curCol;
          let addedRow = false;

          if (!e.shiftKey) {
            if (curCol < maxCol) {
              nextCol = curCol + 1;
            } else if (curRow < maxRow) {
              nextRow = curRow + 1;
              nextCol = 0;
            } else {
              // Append a new row at the bottom when pressing Tab on last cell
              model.rows.push(Array(totalColCount()).fill(""));
              nextRow = curRow + 1;
              nextCol = 0;
              addedRow = true;
            }
          } else {
            if (curCol > 0) {
              nextCol = curCol - 1;
            } else if (curRow > 0) {
              nextRow = curRow - 1;
              nextCol = maxCol;
            } else {
              return;
            }
          }

          if (serializeMarkdownTable(model) !== this.markdown) {
            if (
              commitModelToDoc({
                row: nextRow,
                col: nextCol,
                selectAll: addedRow,
              })
            ) {
              return;
            }
          }
          openCellEditor(nextRow, nextCol, addedRow);
          return;
        }

        if (e.key === "Enter" && e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const start = ta.selectionStart ?? ta.value.length;
          const end = ta.selectionEnd ?? ta.value.length;
          ta.setRangeText("<br>", start, end, "end");
          resizeTextarea();
          return;
        }

        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          const curRow = activeRow;
          const curCol = activeCol;
          commitActiveDraftIntoModel();
          if (curRow + 1 < totalRowCount()) {
            if (serializeMarkdownTable(model) !== this.markdown) {
              if (commitModelToDoc({ row: curRow + 1, col: curCol })) {
                return;
              }
            }
            openCellEditor(curRow + 1, curCol, false);
          } else {
            const committed = commitModelToDoc();
            if (!committed) {
              restoreRenderedCell();
            }
            window.requestAnimationFrame(() => {
              const range = getRangeOrFallback();
              if (!range) {
                view.focus();
                return;
              }
              if (range.to >= view.state.doc.length) {
                view.dispatch({
                  changes: { from: range.to, to: range.to, insert: "\n" },
                  selection: { anchor: range.to + 1 },
                  scrollIntoView: true,
                });
              } else {
                const nextLine = view.state.doc.lineAt(
                  Math.min(view.state.doc.length, range.to + 1)
                );
                view.dispatch({
                  selection: { anchor: nextLine.from },
                  scrollIntoView: true,
                });
              }
              view.focus();
            });
          }
          return;
        }

        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          commitActiveDraftIntoModel();
          const committed = commitModelToDoc();
          if (!committed) {
            restoreRenderedCell();
          }
          const range = getRangeOrFallback();
          if (range) {
            view.dispatch({
              selection: { anchor: range.from },
            });
          }
        }
      });

      ta.addEventListener("blur", (e) => {
        if (isTransitioningCell || ta !== activeTextarea) {
          return;
        }
        activeFlushCallbacks.delete(flushCurrentCell);
        const related = e.relatedTarget as Node | null;
        if (related && wrap.contains(related)) {
          return;
        }
        commitActiveDraftIntoModel();
        if (serializeMarkdownTable(model) !== this.markdown) {
          const committed = commitModelToDoc();
          if (!committed) restoreRenderedCell();
        } else {
          restoreRenderedCell();
        }
      });

      ta.focus();
      if (selectAll) {
        ta.select();
      } else {
        const len = ta.value.length;
        ta.setSelectionRange(len, len);
      }
    };

    const runToolbarAction = (action: string) => {
      commitActiveDraftIntoModel();
      const targetRow = activeRow >= 0 ? activeRow : lastRow;
      const targetCol = activeCol >= 0 ? activeCol : lastCol;
      const cols = totalColCount();

      switch (action) {
        case "add-row-above": {
          const insertIdx = Math.max(0, targetRow - 1);
          model.rows.splice(insertIdx, 0, Array(cols).fill(""));
          commitModelToDoc({ row: insertIdx + 1, col: targetCol, selectAll: true });
          break;
        }
        case "add-row-below": {
          const insertIdx = targetRow === 0 ? 0 : targetRow;
          model.rows.splice(insertIdx, 0, Array(cols).fill(""));
          commitModelToDoc({ row: insertIdx + 1, col: targetCol, selectAll: true });
          break;
        }
        case "del-row": {
          if (targetRow <= 0 || model.rows.length === 0) return;
          model.rows.splice(targetRow - 1, 1);
          const nextRow = Math.min(targetRow, totalRowCount() - 1);
          commitModelToDoc({ row: nextRow, col: targetCol });
          break;
        }
        case "add-col-left": {
          model.headers.splice(targetCol, 0, "新列");
          model.alignments.splice(targetCol, 0, "left");
          model.rows.forEach((r) => r.splice(targetCol, 0, ""));
          commitModelToDoc({ row: targetRow, col: targetCol, selectAll: true });
          break;
        }
        case "add-col-right": {
          const nextCol = targetCol + 1;
          model.headers.splice(nextCol, 0, "新列");
          model.alignments.splice(nextCol, 0, "left");
          model.rows.forEach((r) => r.splice(nextCol, 0, ""));
          commitModelToDoc({ row: targetRow, col: nextCol, selectAll: true });
          break;
        }
        case "del-col": {
          if (cols <= 1) return;
          model.headers.splice(targetCol, 1);
          model.alignments.splice(targetCol, 1);
          model.rows.forEach((r) => r.splice(targetCol, 1));
          const nextCol = Math.min(targetCol, totalColCount() - 1);
          commitModelToDoc({ row: targetRow, col: nextCol });
          break;
        }
        case "align-left":
        case "align-center":
        case "align-right": {
          const nextAlign: AlignType =
            action === "align-center"
              ? "center"
              : action === "align-right"
              ? "right"
              : "left";
          model.alignments[targetCol] = nextAlign;
          const committed = commitModelToDoc({ row: targetRow, col: targetCol });
          if (!committed) {
            syncToolbarState();
          }
          break;
        }
        case "toggle-source": {
          const range = getRangeOrFallback();
          if (!range) return;
          commitModelToDoc();
          view.dispatch({
            selection: { anchor: range.from },
            effects: setRawTablePosEffect.of(range.from),
            scrollIntoView: true,
          });
          view.focus();
          break;
        }
        case "delete-table": {
          const range = getRangeOrFallback();
          if (!range) return;
          const delTo =
            range.to < view.state.doc.length &&
            view.state.doc.sliceString(range.to, range.to + 1) === "\n"
              ? range.to + 1
              : range.to;
          view.dispatch({
            changes: { from: range.from, to: delTo, insert: "" },
            selection: { anchor: range.from },
          });
          view.focus();
          break;
        }
      }
    };

    const addToolButton = (
      action: string,
      iconHtml: string,
      title: string,
      isDanger = false
    ) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cm-md-table-tool-btn ${isDanger ? "is-danger" : ""}`;
      btn.dataset.tableAction = action;
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.innerHTML = iconHtml;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        runToolbarAction(action);
      });
      toolbar.appendChild(btn);
    };

    const addDivider = () => {
      const div = document.createElement("span");
      div.className = "cm-md-table-tool-divider";
      toolbar.appendChild(div);
    };

    addToolButton("add-row-above", ICON_ROW_ABOVE, "上方插入行");
    addToolButton("add-row-below", ICON_ROW_BELOW, "下方插入行");
    addToolButton("del-row", ICON_ROW_DEL, "删除当前行");
    addDivider();
    addToolButton("add-col-left", ICON_COL_LEFT, "左侧插入列");
    addToolButton("add-col-right", ICON_COL_RIGHT, "右侧插入列");
    addToolButton("del-col", ICON_COL_DEL, "删除当前列");
    addDivider();
    addToolButton("align-left", ICON_ALIGN_L, "左对齐");
    addToolButton("align-center", ICON_ALIGN_C, "居中对齐");
    addToolButton("align-right", ICON_ALIGN_R, "右对齐");
    addDivider();
    addToolButton("toggle-source", ICON_SOURCE, "切换查看表格源码");
    addToolButton("delete-table", ICON_TRASH, "删除整个表格", true);

    wrap.appendChild(toolbar);

    // Build table header
    const thead = document.createElement("thead");
    const headTr = document.createElement("tr");
    const headCells: HTMLTableCellElement[] = [];
    model.headers.forEach((cell, colIdx) => {
      const th = document.createElement("th");
      th.style.textAlign = model.alignments[colIdx] ?? "left";
      th.innerHTML = renderInlineCellHtml(cell);
      th.addEventListener("mouseenter", () => {
        lastRow = 0;
        lastCol = colIdx;
        if (activeRow < 0) syncToolbarState();
      });
      th.addEventListener("mousedown", (e) => {
        if (activeRow === 0 && activeCol === colIdx) return;
        e.preventDefault();
        e.stopPropagation();
        openCellEditor(0, colIdx, false);
      });
      headCells.push(th);
      headTr.appendChild(th);
    });
    cellElements.push(headCells);
    thead.appendChild(headTr);
    table.appendChild(thead);

    // Build table body
    const tbody = document.createElement("tbody");
    model.rows.forEach((row, bodyIdx) => {
      const rowNum = bodyIdx + 1;
      const tr = document.createElement("tr");
      const rowCells: HTMLTableCellElement[] = [];
      for (let colIdx = 0; colIdx < model.headers.length; colIdx++) {
        const td = document.createElement("td");
        td.style.textAlign = model.alignments[colIdx] ?? "left";
        td.innerHTML = renderInlineCellHtml(row[colIdx] ?? "");
        td.addEventListener("mouseenter", () => {
          lastRow = rowNum;
          lastCol = colIdx;
          if (activeRow < 0) syncToolbarState();
        });
        td.addEventListener("mousedown", (e) => {
          if (activeRow === rowNum && activeCol === colIdx) return;
          e.preventDefault();
          e.stopPropagation();
          openCellEditor(rowNum, colIdx, false);
        });
        rowCells.push(td);
        tr.appendChild(td);
      }
      cellElements.push(rowCells);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    syncToolbarState();

    // Restore pending cell focus after CodeMirror remounts the TableWidget
    const pending = pendingCellFocusMap.get(view);
    if (pending && pending.expiresAt > Date.now()) {
      window.requestAnimationFrame(() => {
        const curPending = pendingCellFocusMap.get(view);
        if (!curPending || !wrap.isConnected) return;
        const range = findTableNodeRange(view, wrap);
        if (range && Math.abs(range.from - curPending.tableFrom) <= 4) {
          pendingCellFocusMap.delete(view);
          const safeRow = Math.min(curPending.row, totalRowCount() - 1);
          const safeCol = Math.min(curPending.col, totalColCount() - 1);
          openCellEditor(safeRow, safeCol, curPending.selectAll);
        }
      });
    }

    return wrap;
  }

  destroy(): void {
    // Cleanup handled on blur/remount; activeFlushCallbacks checks wrap.isConnected via findTableNodeRange
  }

  ignoreEvent(): boolean {
    return true;
  }
}
