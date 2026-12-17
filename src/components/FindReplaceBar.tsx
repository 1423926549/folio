import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findNext,
  findPrevious,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { ChevronDown, ChevronRight, ArrowUp, ArrowDown, X } from "lucide-react";

interface FindReplaceBarProps {
  view: EditorView | null;
  initialShowReplace: boolean;
  onClose: () => void;
}

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  view,
  initialShowReplace,
  onClose,
}) => {
  const [searchText, setSearchText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regexp, setRegexp] = useState(false);
  const [showReplace, setShowReplace] = useState(initialShowReplace);
  const [matchStats, setMatchStats] = useState({ current: 0, total: 0 });

  const findInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShowReplace(initialShowReplace);
  }, [initialShowReplace]);

  // Seed search box from editor selection when opened
  useEffect(() => {
    if (view) {
      const sel = view.state.selection.main;
      if (!sel.empty && sel.to - sel.from <= 120) {
        const selected = view.state.sliceDoc(sel.from, sel.to);
        if (!selected.includes("\n")) {
          setSearchText(selected);
        }
      }
    }
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, [view]);

  const queryObj = useMemo(() => {
    return new SearchQuery({
      search: searchText,
      replace: replaceText,
      caseSensitive,
      regexp,
    });
  }, [searchText, replaceText, caseSensitive, regexp]);

  const recomputeStats = useCallback(
    (targetView: EditorView, q: SearchQuery) => {
      if (!q.search || !q.valid) {
        setMatchStats({ current: 0, total: 0 });
        return;
      }
      const cursor = q.getCursor(targetView.state.doc);
      const selFrom = targetView.state.selection.main.from;
      const selTo = targetView.state.selection.main.to;
      let total = 0;
      let current = 0;
      let step = cursor.next();
      while (!step.done && total < 2000) {
        total += 1;
        if (step.value.from === selFrom && step.value.to === selTo) {
          current = total;
        }
        step = cursor.next();
      }
      setMatchStats({ current, total });
    },
    []
  );

  // Sync query into CodeMirror search state
  useEffect(() => {
    if (!view) return;
    view.dispatch({
      effects: setSearchQuery.of(queryObj),
    });
    recomputeStats(view, queryObj);
  }, [view, queryObj, recomputeStats]);

  // Clear highlight on unmount
  useEffect(() => {
    return () => {
      if (view) {
        view.dispatch({
          effects: setSearchQuery.of(new SearchQuery({ search: "" })),
        });
      }
    };
  }, [view]);

  const handleFindNext = () => {
    if (!view || !queryObj.valid) return;
    findNext(view);
    recomputeStats(view, queryObj);
  };

  const handleFindPrev = () => {
    if (!view || !queryObj.valid) return;
    findPrevious(view);
    recomputeStats(view, queryObj);
  };

  const handleReplaceNext = () => {
    if (!view || !queryObj.valid) return;
    replaceNext(view);
    recomputeStats(view, queryObj);
  };

  const handleReplaceAll = () => {
    if (!view || !queryObj.valid) return;
    replaceAll(view);
    recomputeStats(view, queryObj);
  };

  const handleClose = () => {
    if (view) {
      view.dispatch({
        effects: setSearchQuery.of(new SearchQuery({ search: "" })),
      });
      view.focus();
    }
    onClose();
  };

  const invalidRegex = Boolean(searchText && regexp && !queryObj.valid);

  return (
    <div
      className="find-replace-bar"
      role="region"
      aria-label="文档内查找与替换"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          handleClose();
        }
      }}
    >
      <div className="find-row">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShowReplace((v) => !v)}
          title={showReplace ? "收起替换" : "展开替换"}
          aria-label="切换替换栏"
        >
          {showReplace ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        <div className={`find-input-shell ${invalidRegex ? "is-invalid" : ""}`}>
          <input
            ref={findInputRef}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="在当前文档中查找..."
            aria-label="查找内容"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) {
                  handleFindPrev();
                } else {
                  handleFindNext();
                }
              }
            }}
          />
          <button
            type="button"
            className={`search-case-btn ${caseSensitive ? "is-active" : ""}`}
            onClick={() => setCaseSensitive((v) => !v)}
            title="区分大小写"
            aria-pressed={caseSensitive}
          >
            Aa
          </button>
          <button
            type="button"
            className={`search-case-btn ${regexp ? "is-active" : ""}`}
            onClick={() => setRegexp((v) => !v)}
            title="正则表达式"
            aria-pressed={regexp}
          >
            .*
          </button>
        </div>

        <span className="find-count">
          {!searchText
            ? "0/0"
            : invalidRegex
              ? "正则无效"
              : matchStats.total === 0
                ? "0/0"
                : `${matchStats.current || "-"}/${matchStats.total}`}
        </span>

        <button
          type="button"
          className="icon-btn"
          onClick={handleFindPrev}
          title="上一个 (Shift+Enter)"
          aria-label="上一个匹配"
        >
          <ArrowUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={handleFindNext}
          title="下一个 (Enter)"
          aria-label="下一个匹配"
        >
          <ArrowDown size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={handleClose}
          title="关闭 (Esc)"
          aria-label="关闭查找栏"
        >
          <X size={14} />
        </button>
      </div>

      {showReplace && (
        <div className="find-row replace-row">
          <div className="find-spacer" />
          <div className="find-input-shell">
            <input
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="替换为..."
              aria-label="替换内容"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleReplaceNext();
                }
              }}
            />
          </div>
          <button
            type="button"
            className="find-action-btn"
            onClick={handleReplaceNext}
            disabled={!queryObj.valid}
          >
            替换
          </button>
          <button
            type="button"
            className="find-action-btn"
            onClick={handleReplaceAll}
            disabled={!queryObj.valid}
          >
            全部
          </button>
        </div>
      )}
    </div>
  );
};
