import React, { useEffect, useRef, useState } from "react";
import type { StateCommand } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  Bold,
  CheckSquare,
  ChevronDown,
  Code,
  GitBranch,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Sigma,
  SquareCode,
  Strikethrough,
  Table2,
} from "lucide-react";
import {
  type ActiveFormatState,
  insertCodeBlockCommand,
  insertHorizontalRuleCommand,
  insertMathBlockCommand,
  insertMermaidBlockCommand,
  insertTableCommand,
  setHeadingLevel,
  toggleInlineWrap,
  toggleLinePrefix,
} from "../editor/commands";

interface EditorToolbarProps {
  view: EditorView | null;
  formatState: ActiveFormatState;
  onInsertImage?: () => void;
}

const HEADING_OPTIONS = [
  { level: 0, label: "正文", shortcut: "Ctrl+0" },
  { level: 1, label: "一级标题", shortcut: "Ctrl+1" },
  { level: 2, label: "二级标题", shortcut: "Ctrl+2" },
  { level: 3, label: "三级标题", shortcut: "Ctrl+3" },
  { level: 4, label: "四级标题", shortcut: "Ctrl+4" },
];

const GRID_ROWS = 6;
const GRID_COLS = 6;

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  view,
  formatState,
  onInsertImage,
}) => {
  const [openMenu, setOpenMenu] = useState<"heading" | "table" | null>(null);
  const [hoverSize, setHoverSize] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });
  const toolbarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (
        toolbarRef.current &&
        !toolbarRef.current.contains(e.target as Node)
      ) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const runCmd = (cmd: StateCommand) => {
    if (!view) return;
    cmd({ state: view.state, dispatch: view.dispatch });
    view.focus();
  };

  const handleInsertTable = (rows: number, cols: number) => {
    setOpenMenu(null);
    if (!view) return;
    insertTableCommand(Math.max(2, rows), cols)(view);
  };

  const headingLabel =
    formatState.headingLevel > 0 ? `H${formatState.headingLevel}` : "正文";

  return (
    <div
      ref={toolbarRef}
      className="editor-toolbar"
      role="toolbar"
      aria-label="编辑与插入工具栏"
    >
      {/* Heading dropdown */}
      <div className="toolbar-group toolbar-dropdown-wrap">
        <button
          type="button"
          className={`toolbar-dropdown-trigger ${
            formatState.headingLevel > 0 ? "is-active" : ""
          }`}
          onMouseDown={(e) => {
            e.preventDefault();
            setOpenMenu((m) => (m === "heading" ? null : "heading"));
          }}
          title="段落与标题样式"
          aria-expanded={openMenu === "heading"}
        >
          <span>{headingLabel}</span>
          <ChevronDown size={12} />
        </button>

        {openMenu === "heading" && (
          <div className="toolbar-popover heading-menu-popover" role="menu">
            {HEADING_OPTIONS.map((opt) => (
              <button
                key={opt.level}
                type="button"
                role="menuitem"
                className={`heading-menu-item ${
                  formatState.headingLevel === opt.level ? "is-active" : ""
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpenMenu(null);
                  runCmd(setHeadingLevel(opt.level));
                }}
              >
                <span className={`heading-preview is-h${opt.level}`}>
                  {opt.label}
                </span>
                <span className="heading-shortcut">{opt.shortcut}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <span className="toolbar-divider" />

      {/* Inline formatting */}
      <div className="toolbar-group">
        <button
          type="button"
          className={`toolbar-btn ${formatState.isBold ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("**", "加粗文本"));
          }}
          title="加粗 (Ctrl+B)"
          aria-label="加粗"
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isItalic ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("*", "斜体文本"));
          }}
          title="斜体 (Ctrl+I)"
          aria-label="斜体"
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isStrike ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("~~", "删除线文本"));
          }}
          title="删除线 (Ctrl+Shift+X)"
          aria-label="删除线"
        >
          <Strikethrough size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isInlineCode ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("`", "code"));
          }}
          title="行内代码 (Ctrl+`)"
          aria-label="行内代码"
        >
          <Code size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("$", "x^2"));
          }}
          title="行内公式 ($...$)"
          aria-label="行内公式"
        >
          <span className="toolbar-math-glyph">f(x)</span>
        </button>
      </div>

      <span className="toolbar-divider" />

      {/* Block / Lists */}
      <div className="toolbar-group">
        <button
          type="button"
          className={`toolbar-btn ${formatState.isQuote ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleLinePrefix("quote"));
          }}
          title="引用块"
          aria-label="引用块"
        >
          <Quote size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isBullet ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleLinePrefix("bullet"));
          }}
          title="无序列表"
          aria-label="无序列表"
        >
          <List size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isOrdered ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleLinePrefix("ordered"));
          }}
          title="有序列表"
          aria-label="有序列表"
        >
          <ListOrdered size={14} />
        </button>
        <button
          type="button"
          className={`toolbar-btn ${formatState.isTask ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleLinePrefix("task"));
          }}
          title="任务清单"
          aria-label="任务清单"
        >
          <CheckSquare size={14} />
        </button>
      </div>

      <span className="toolbar-divider" />

      {/* Insert elements */}
      <div className="toolbar-group toolbar-dropdown-wrap">
        <button
          type="button"
          className={`toolbar-btn ${openMenu === "table" ? "is-active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            setHoverSize({ rows: 3, cols: 3 });
            setOpenMenu((m) => (m === "table" ? null : "table"));
          }}
          title="插入表格"
          aria-label="插入表格"
          aria-expanded={openMenu === "table"}
        >
          <Table2 size={14} />
        </button>

        {openMenu === "table" && (
          <div
            className="toolbar-popover table-grid-popover"
            role="dialog"
            aria-label="选择表格行列数"
          >
            <div className="table-grid-label">
              插入 {Math.max(2, hoverSize.rows)} × {hoverSize.cols} 表格
            </div>
            <div
              className="table-grid-cells"
              style={{
                gridTemplateColumns: `repeat(${GRID_COLS}, 18px)`,
              }}
            >
              {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, idx) => {
                const r = Math.floor(idx / GRID_COLS) + 1;
                const c = (idx % GRID_COLS) + 1;
                const active = r <= hoverSize.rows && c <= hoverSize.cols;
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    className={`table-grid-cell ${active ? "is-selected" : ""}`}
                    aria-label={`插入 ${Math.max(2, r)} 行 ${c} 列表格`}
                    onMouseEnter={() => setHoverSize({ rows: r, cols: c })}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleInsertTable(r, c);
                    }}
                  />
                );
              })}
            </div>
            <div className="table-grid-hint">含表头至少 2 行，支持点击单元格编辑</div>
          </div>
        )}

        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(toggleInlineWrap("", "链接文本", true));
          }}
          title="插入链接 (Ctrl+K)"
          aria-label="插入链接"
        >
          <Link2 size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            setOpenMenu(null);
            onInsertImage?.();
          }}
          title="插入图片"
          aria-label="插入图片"
        >
          <ImagePlus size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(insertCodeBlockCommand("ts"));
          }}
          title="插入代码块"
          aria-label="插入代码块"
        >
          <SquareCode size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(insertMathBlockCommand);
          }}
          title="插入公式块 ($$)"
          aria-label="插入公式块"
        >
          <Sigma size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(insertMermaidBlockCommand);
          }}
          title="插入 Mermaid 流程图"
          aria-label="插入 Mermaid 流程图"
        >
          <GitBranch size={14} />
        </button>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={(e) => {
            e.preventDefault();
            runCmd(insertHorizontalRuleCommand);
          }}
          title="插入分割线"
          aria-label="插入分割线"
        >
          <Minus size={14} />
        </button>
      </div>
    </div>
  );
};
