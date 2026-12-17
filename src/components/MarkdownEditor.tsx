import React, { useEffect, useImperativeHandle, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { search } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers } from "@codemirror/view";
import { EditorToolbar } from "./EditorToolbar";
import { FindReplaceBar } from "./FindReplaceBar";
import {
  createBlockDecorationsField,
  refreshBlockDecorationsEffect,
} from "../editor/blockDecorations";
import {
  type ActiveFormatState,
  getActiveFormatState,
} from "../editor/commands";
import {
  createFocusModeExtension,
  createTypewriterExtension,
} from "../editor/focusAndTypewriter";
import { livePreviewPlugin, pendingHeadingLineField } from "../editor/livePreview";
import { folioMarkdownKeymap } from "../editor/shortcuts";
import {
  flushActiveTableEdits,
  rawTablePosField,
} from "../editor/tableWidget";
import {
  folioEditorTheme,
  folioSourceTheme,
  getSyntaxThemeExtension,
} from "../editor/theme";
import type { JumpRequest, ThemeMode } from "../types";

export interface MarkdownEditorHandle {
  insertTextAtCursor: (text: string) => void;
  focus: () => void;
  flushPendingEdits: () => void;
  getMarkdown: () => string;
}

const DEFAULT_FORMAT_STATE: ActiveFormatState = {
  headingLevel: 0,
  isQuote: false,
  isBullet: false,
  isOrdered: false,
  isTask: false,
  isBold: false,
  isItalic: false,
  isStrike: false,
  isInlineCode: false,
};

function formatStatesEqual(a: ActiveFormatState, b: ActiveFormatState): boolean {
  return (
    a.headingLevel === b.headingLevel &&
    a.isQuote === b.isQuote &&
    a.isBullet === b.isBullet &&
    a.isOrdered === b.isOrdered &&
    a.isTask === b.isTask &&
    a.isBold === b.isBold &&
    a.isItalic === b.isItalic &&
    a.isStrike === b.isStrike &&
    a.isInlineCode === b.isInlineCode
  );
}

interface MarkdownEditorProps {
  tabId: string;
  content: string;
  notePath: string | null;
  workspaceRoot: string;
  theme: ThemeMode;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  jumpRequest: JumpRequest | null;
  findBarOpen: boolean;
  findWithReplace: boolean;
  externalConflict?: boolean;
  onCloseFindBar: () => void;
  onChange: (tabId: string, newMarkdown: string) => void;
  onPasteImage?: (file: File) => Promise<void>;
  onInsertImage?: () => void;
  onReloadFromDisk?: () => void;
  onKeepLocalContent?: () => void;
}

export const MarkdownEditor = React.forwardRef<
  MarkdownEditorHandle,
  MarkdownEditorProps
>(
  (
    {
      tabId,
      content,
      notePath,
      workspaceRoot,
      theme,
      sourceMode,
      focusMode,
      typewriterMode,
      jumpRequest,
      findBarOpen,
      findWithReplace,
      externalConflict,
      onCloseFindBar,
      onChange,
      onPasteImage,
      onInsertImage,
      onReloadFromDisk,
      onKeepLocalContent,
    },
    ref
  ) => {
    const viewportRef = useRef<HTMLDivElement>(null);
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const [editorViewState, setEditorViewState] =
      React.useState<EditorView | null>(null);
    const [formatState, setFormatState] =
      React.useState<ActiveFormatState>(DEFAULT_FORMAT_STATE);

    const onChangeRef = useRef(onChange);
    const onPasteImageRef = useRef(onPasteImage);
    const contextRef = useRef({
      theme,
      notePath,
      workspaceRoot,
      sourceMode,
    });
    onChangeRef.current = onChange;
    onPasteImageRef.current = onPasteImage;
    contextRef.current = { theme, notePath, workspaceRoot, sourceMode };

    const themeCompRef = useRef(new Compartment());
    const modeCompRef = useRef(new Compartment());
    const focusCompRef = useRef(new Compartment());
    const typewriterCompRef = useRef(new Compartment());
    const latestDocRef = useRef(content);

    const buildModeExtensions = (isSource: boolean): Extension => {
      if (isSource) {
        return [lineNumbers(), folioSourceTheme];
      }
      return [livePreviewPlugin];
    };

    useImperativeHandle(
      ref,
      () => ({
        insertTextAtCursor(text: string) {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
            scrollIntoView: true,
          });
          view.focus();
        },
        focus() {
          viewRef.current?.focus();
        },
        flushPendingEdits() {
          flushActiveTableEdits();
        },
        getMarkdown() {
          return viewRef.current?.state.doc.toString() ?? latestDocRef.current;
        },
      }),
      []
    );

    // Mount / recreate CodeMirror 6 instance when switching tabId
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      host.innerHTML = "";
      latestDocRef.current = content;

      const blockField = createBlockDecorationsField(() => contextRef.current);

      const pasteDomHandler = EditorView.domEventHandlers({
        paste(event) {
          const items = event.clipboardData?.items;
          if (!items || !onPasteImageRef.current) return false;
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.kind === "file" && item.type.startsWith("image/")) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                void onPasteImageRef.current(file);
                return true;
              }
            }
          }
          return false;
        },
        mousedown(event, view) {
          // Ctrl/Cmd + Click opens external http(s) markdown links
          if (!(event.ctrlKey || event.metaKey)) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          const line = view.state.doc.lineAt(pos);
          const linkMatches = line.text.matchAll(
            /\[[^\]]+\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)]+)/g
          );
          for (const m of linkMatches) {
            if (m.index === undefined) continue;
            const start = line.from + m.index;
            const end = start + m[0].length;
            if (pos >= start && pos <= end) {
              const url = m[1] || m[2];
              if (url) {
                event.preventDefault();
                window.open(url, "_blank", "noopener,noreferrer");
                return true;
              }
            }
          }
          return false;
        },
      });

      const state = EditorState.create({
        doc: content,
        extensions: [
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          markdown({
            base: markdownLanguage,
            codeLanguages: languages,
            addKeymap: false,
          }),
          search({ top: true }),
          pendingHeadingLineField,
          rawTablePosField,
          blockField,
          folioEditorTheme,
          themeCompRef.current.of(getSyntaxThemeExtension(contextRef.current.theme)),
          modeCompRef.current.of(
            buildModeExtensions(contextRef.current.sourceMode)
          ),
          focusCompRef.current.of(
            focusMode ? createFocusModeExtension() : []
          ),
          typewriterCompRef.current.of(
            typewriterMode
              ? createTypewriterExtension(() => viewportRef.current)
              : []
          ),
          keymap.of([
            ...folioMarkdownKeymap,
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          pasteDomHandler,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const nextDoc = update.state.doc.toString();
              latestDocRef.current = nextDoc;
              onChangeRef.current(tabId, nextDoc);
            }
            if (update.docChanged || update.selectionSet) {
              const nextFormat = getActiveFormatState(update.state);
              setFormatState((prev) =>
                formatStatesEqual(prev, nextFormat) ? prev : nextFormat
              );
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: host,
      });

      viewRef.current = view;
      setEditorViewState(view);
      setFormatState(getActiveFormatState(view.state));

      return () => {
        view.destroy();
        viewRef.current = null;
        setEditorViewState(null);
      };
      // Recreate only when active tab changes
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tabId]);

    // Sync external reloads (e.g. disk watcher reload) into existing CM6 instance
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (content !== current && content !== latestDocRef.current) {
        latestDocRef.current = content;
        const prevAnchor = Math.min(view.state.selection.main.head, content.length);
        view.dispatch({
          changes: { from: 0, to: current.length, insert: content },
          selection: { anchor: prevAnchor },
        });
      }
    }, [content]);

    // Dynamically reconfigure theme, source mode, notePath/workspaceRoot
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (sourceMode) {
        flushActiveTableEdits();
      }
      view.dispatch({
        effects: [
          themeCompRef.current.reconfigure(getSyntaxThemeExtension(theme)),
          modeCompRef.current.reconfigure(buildModeExtensions(sourceMode)),
          refreshBlockDecorationsEffect.of(null),
        ],
      });
    }, [theme, sourceMode, notePath, workspaceRoot]);

    // Dynamically reconfigure Focus Mode
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: focusCompRef.current.reconfigure(
          focusMode ? createFocusModeExtension() : []
        ),
      });
    }, [focusMode]);

    // Dynamically reconfigure Typewriter Mode
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: typewriterCompRef.current.reconfigure(
          typewriterMode
            ? createTypewriterExtension(() => viewportRef.current)
            : []
        ),
      });
    }, [typewriterMode]);

    // Outline & search jump handler
    useEffect(() => {
      if (!jumpRequest) return;
      const view = viewRef.current;
      const viewport = viewportRef.current;
      if (!view || !viewport) return;

      const timer = window.setTimeout(() => {
        const doc = view.state.doc;
        const lineNum = Math.max(1, Math.min(doc.lines, jumpRequest.line));
        const line = doc.line(lineNum);
        view.dispatch({
          selection: { anchor: line.from },
        });
        view.focus();

        const coords = view.coordsAtPos(line.from);
        if (coords) {
          const vpRect = viewport.getBoundingClientRect();
          const targetTop =
            viewport.scrollTop + (coords.top - vpRect.top) - vpRect.height * 0.32;
          viewport.scrollTo({
            top: Math.max(0, targetTop),
            behavior: "smooth",
          });
        }
      }, 30);

      return () => window.clearTimeout(timer);
    }, [jumpRequest]);

    return (
      <div className="editor-container">
        <EditorToolbar
          view={editorViewState}
          formatState={formatState}
          onInsertImage={onInsertImage}
        />

        {externalConflict && (
          <div className="conflict-banner" role="alert">
            <span>当前文件已在外部被修改，且本地存在未保存更改。</span>
            <div className="conflict-actions">
              <button
                type="button"
                className="conflict-btn is-primary"
                onClick={onReloadFromDisk}
              >
                重新加载磁盘版本
              </button>
              <button
                type="button"
                className="conflict-btn"
                onClick={onKeepLocalContent}
              >
                保留当前内容
              </button>
            </div>
          </div>
        )}

        {findBarOpen && (
          <FindReplaceBar
            view={editorViewState}
            initialShowReplace={findWithReplace}
            onClose={onCloseFindBar}
          />
        )}

        <div
          ref={viewportRef}
          className={[
            "editor-viewport",
            focusMode && !sourceMode ? "is-focus-mode" : "",
            typewriterMode ? "is-typewriter" : "",
            sourceMode ? "is-source-mode" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="editor-paper-column">
            <div ref={hostRef} className="folio-cm-root" />
          </div>
        </div>
      </div>
    );
  }
);

MarkdownEditor.displayName = "MarkdownEditor";
