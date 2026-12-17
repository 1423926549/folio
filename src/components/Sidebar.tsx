import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus,
  FileText,
  FileUp,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderX,
  ListTree,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { basenamePath } from "../services/workspace";
import type {
  FileNode,
  OutlineItem,
  RecentFileEntry,
  SearchFileResult,
  SidebarMode,
} from "../types";

interface SidebarProps {
  visible: boolean;
  mode: SidebarMode;
  isTauri: boolean;
  workspaceRoot: string;
  fileTree: FileNode[];
  recentFiles: RecentFileEntry[];
  activeFilePath: string | null;
  searchQuery: string;
  caseSensitive: boolean;
  searchResults: SearchFileResult[];
  isSearching: boolean;
  outline: OutlineItem[];
  onChangeMode: (mode: SidebarMode) => void;
  onOpenFiles: () => void;
  onOpenFolder: () => void;
  onCloseFolder: () => void;
  onRefreshTree: () => void;
  onOpenFile: (path: string, line?: number) => void;
  onClearRecentFiles: () => void;
  onCreateFile: (parentDir: string, fileName: string) => Promise<void>;
  onCreateFolder: (parentDir: string, folderName: string) => Promise<void>;
  onRenameEntry: (oldPath: string, newName: string) => Promise<void>;
  onDeleteEntry: (path: string) => Promise<void>;
  onSearchQueryChange: (query: string) => void;
  onToggleCaseSensitive: () => void;
  onJumpToHeading: (item: OutlineItem) => void;
}

interface TreeItemProps {
  node: FileNode;
  depth: number;
  activeFilePath: string | null;
  expandedDirs: Set<string>;
  renamingPath: string | null;
  renameDraft: string;
  confirmDeletePath: string | null;
  onToggleDir: (path: string) => void;
  onOpenFile: (path: string) => void;
  onStartCreateInDir: (dirPath: string) => void;
  onStartRename: (node: FileNode) => void;
  onRenameDraftChange: (val: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onRequestDelete: (path: string) => void;
  onConfirmDelete: (path: string) => void;
  onCancelDelete: () => void;
}

const FileTreeItem: React.FC<TreeItemProps> = ({
  node,
  depth,
  activeFilePath,
  expandedDirs,
  renamingPath,
  renameDraft,
  confirmDeletePath,
  onToggleDir,
  onOpenFile,
  onStartCreateInDir,
  onStartRename,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}) => {
  const isExpanded = expandedDirs.has(node.path);
  const isSelected = !node.isDir && activeFilePath === node.path;
  const isRenaming = renamingPath === node.path;
  const isConfirmingDelete = confirmDeletePath === node.path;
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isRenaming) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [isRenaming]);

  return (
    <div>
      <div
        className={`tree-row ${isSelected ? "is-selected" : ""}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => {
          if (isRenaming || isConfirmingDelete) return;
          if (node.isDir) {
            onToggleDir(node.path);
          } else {
            onOpenFile(node.path);
          }
        }}
      >
        <span className="tree-chevron">
          {node.isDir ? (
            isExpanded ? (
              <ChevronDown size={13} />
            ) : (
              <ChevronRight size={13} />
            )
          ) : null}
        </span>

        {node.isDir ? (
          isExpanded ? (
            <FolderOpen size={14} color="var(--accent)" />
          ) : (
            <Folder size={14} color="var(--ink-secondary)" />
          )
        ) : (
          <FileText
            size={14}
            color={isSelected ? "var(--accent)" : "var(--ink-secondary)"}
          />
        )}

        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="tree-rename-input"
            value={renameDraft}
            onChange={(e) => onRenameDraftChange(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onCommitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onCancelRename();
              }
            }}
            onBlur={onCommitRename}
          />
        ) : (
          <span className="tree-name" title={node.path}>
            {node.name}
          </span>
        )}

        {!isRenaming && isConfirmingDelete ? (
          <div
            className="tree-row-actions"
            style={{ display: "flex" }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="icon-btn is-danger"
              title="确认删除"
              onClick={() => onConfirmDelete(node.path)}
            >
              <Check size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="取消删除"
              onClick={onCancelDelete}
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          !isRenaming && (
            <div
              className="tree-row-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {node.isDir && (
                <button
                  type="button"
                  className="icon-btn"
                  title="在此文件夹新建笔记"
                  onClick={() => onStartCreateInDir(node.path)}
                >
                  <FilePlus size={12} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                title="重命名"
                onClick={() => onStartRename(node)}
              >
                <Pencil size={12} />
              </button>
              <button
                type="button"
                className="icon-btn is-danger"
                title="删除"
                onClick={() => onRequestDelete(node.path)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          )
        )}
      </div>

      {node.isDir &&
        isExpanded &&
        node.children?.map((child) => (
          <FileTreeItem
            key={child.path}
            node={child}
            depth={depth + 1}
            activeFilePath={activeFilePath}
            expandedDirs={expandedDirs}
            renamingPath={renamingPath}
            renameDraft={renameDraft}
            confirmDeletePath={confirmDeletePath}
            onToggleDir={onToggleDir}
            onOpenFile={onOpenFile}
            onStartCreateInDir={onStartCreateInDir}
            onStartRename={onStartRename}
            onRenameDraftChange={onRenameDraftChange}
            onCommitRename={onCommitRename}
            onCancelRename={onCancelRename}
            onRequestDelete={onRequestDelete}
            onConfirmDelete={onConfirmDelete}
            onCancelDelete={onCancelDelete}
          />
        ))}
    </div>
  );
};

function renderHighlightedLine(
  lineText: string,
  matchStart: number,
  matchEnd: number
): React.ReactNode {
  const safeStart = Math.max(0, Math.min(matchStart, lineText.length));
  const safeEnd = Math.max(safeStart, Math.min(matchEnd, lineText.length));
  return (
    <>
      {lineText.slice(0, safeStart)}
      <mark className="search-highlight">
        {lineText.slice(safeStart, safeEnd)}
      </mark>
      {lineText.slice(safeEnd)}
    </>
  );
}

export const Sidebar: React.FC<SidebarProps> = ({
  visible,
  mode,
  isTauri,
  workspaceRoot,
  fileTree,
  recentFiles,
  activeFilePath,
  searchQuery,
  caseSensitive,
  searchResults,
  isSearching,
  outline,
  onChangeMode,
  onOpenFiles,
  onOpenFolder,
  onCloseFolder,
  onRefreshTree,
  onOpenFile,
  onClearRecentFiles,
  onCreateFile,
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
  onSearchQueryChange,
  onToggleCaseSensitive,
  onJumpToHeading,
}) => {
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [createTarget, setCreateTarget] = useState<{
    kind: "file" | "folder";
    parentDir: string;
  } | null>(null);
  const [createDraft, setCreateDraft] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(
    null
  );

  const createInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Auto-expand top-level folders once when tree loads
  useEffect(() => {
    setExpandedDirs((prev) => {
      if (prev.size > 0) return prev;
      const initial = new Set<string>();
      for (const node of fileTree) {
        if (node.isDir) initial.add(node.path);
      }
      return initial;
    });
  }, [fileTree]);

  useEffect(() => {
    if (createTarget) {
      createInputRef.current?.focus();
    }
  }, [createTarget]);

  useEffect(() => {
    if (visible && mode === "search") {
      searchInputRef.current?.focus();
    }
  }, [visible, mode]);

  const toggleDir = (path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const commitCreate = async () => {
    if (!createTarget) return;
    const trimmed = createDraft.trim();
    const target = createTarget;
    setCreateTarget(null);
    setCreateDraft("");
    if (!trimmed) return;

    if (target.kind === "file") {
      await onCreateFile(target.parentDir, trimmed);
    } else {
      await onCreateFolder(target.parentDir, trimmed);
    }
  };

  const commitRename = async () => {
    if (!renamingPath) return;
    const oldPath = renamingPath;
    const nextName = renameDraft.trim();
    setRenamingPath(null);
    setRenameDraft("");
    if (!nextName || nextName === basenamePath(oldPath)) return;
    await onRenameEntry(oldPath, nextName);
  };

  const totalSearchMatches = searchResults.reduce(
    (sum, item) => sum + item.matches.length,
    0
  );

  return (
    <aside className={`folio-sidebar ${visible ? "" : "is-hidden"}`}>
      <div className="sidebar-brand-row">
        <div className="sidebar-brand">
          <span className="brand-mark">F</span>
          <span>Folio</span>
        </div>
        {!isTauri && <span className="demo-pill">示例工作区</span>}
      </div>

      <div className="sidebar-mode-tabs" role="tablist" aria-label="侧栏视图">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "files"}
          className={`sidebar-mode-btn ${mode === "files" ? "is-active" : ""}`}
          onClick={() => onChangeMode("files")}
        >
          <Folder size={13} />
          <span>文件</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "search"}
          className={`sidebar-mode-btn ${mode === "search" ? "is-active" : ""}`}
          onClick={() => onChangeMode("search")}
        >
          <Search size={13} />
          <span>搜索</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "outline"}
          className={`sidebar-mode-btn ${mode === "outline" ? "is-active" : ""}`}
          onClick={() => onChangeMode("outline")}
        >
          <ListTree size={13} />
          <span>大纲</span>
        </button>
      </div>

      {mode === "files" && (
        <>
          <div className="sidebar-panel-header">
            <span className="workspace-label" title={workspaceRoot}>
              {basenamePath(workspaceRoot) || "单文件模式"}
            </span>
            <div className="sidebar-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={onOpenFiles}
                title="打开单个文件 (Ctrl+O)"
                aria-label="打开文件"
              >
                <FileUp size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onOpenFolder}
                title="打开本地文件夹 (Ctrl+Shift+O)"
                aria-label="打开文件夹"
              >
                <FolderOpen size={14} />
              </button>
              {workspaceRoot && (
                <>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setCreateTarget({
                        kind: "file",
                        parentDir: workspaceRoot,
                      });
                      setCreateDraft("");
                    }}
                    title="新建笔记"
                    aria-label="新建笔记"
                  >
                    <FilePlus size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setCreateTarget({
                        kind: "folder",
                        parentDir: workspaceRoot,
                      });
                      setCreateDraft("");
                    }}
                    title="新建文件夹"
                    aria-label="新建文件夹"
                  >
                    <FolderPlus size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={onRefreshTree}
                    title="刷新目录"
                    aria-label="刷新目录"
                  >
                    <RefreshCw size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={onCloseFolder}
                    title="关闭当前文件夹"
                    aria-label="关闭当前文件夹"
                  >
                    <FolderX size={13} />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="sidebar-scroll">
            {createTarget && (
              <div className="inline-create-box">
                {createTarget.kind === "file" ? (
                  <FileText size={14} color="var(--accent)" />
                ) : (
                  <Folder size={14} color="var(--accent)" />
                )}
                <input
                  ref={createInputRef}
                  value={createDraft}
                  placeholder={
                    createTarget.kind === "file"
                      ? "输入笔记名，例如 日记.md"
                      : "输入文件夹名"
                  }
                  onChange={(e) => setCreateDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commitCreate();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setCreateTarget(null);
                      setCreateDraft("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title="创建"
                  onClick={() => void commitCreate()}
                >
                  <Check size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="取消"
                  onClick={() => {
                    setCreateTarget(null);
                    setCreateDraft("");
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {!workspaceRoot ? (
              <div>
                <div className="sidebar-empty">
                  当前处于单文件模式。
                  <br />
                  可直接打开单个笔记，或按需打开本地文件夹。
                  <div className="sidebar-empty-actions">
                    <button
                      type="button"
                      className="secondary-pill-btn"
                      onClick={onOpenFiles}
                    >
                      <FileUp size={14} />
                      <span>打开文件</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-pill-btn"
                      onClick={onOpenFolder}
                    >
                      <FolderOpen size={14} />
                      <span>打开文件夹</span>
                    </button>
                  </div>
                </div>

                {recentFiles.length > 0 && (
                  <div className="sidebar-recent-section">
                    <div className="sidebar-recent-header">
                      <span>最近打开</span>
                      <button
                        type="button"
                        className="sidebar-recent-clear"
                        onClick={onClearRecentFiles}
                        title="清空最近打开记录"
                      >
                        清空
                      </button>
                    </div>
                    {recentFiles.slice(0, 12).map((rec) => {
                      const isSelected = activeFilePath === rec.path;
                      return (
                        <button
                          key={rec.path}
                          type="button"
                          className={`tree-row recent-file-row ${
                            isSelected ? "is-selected" : ""
                          }`}
                          onClick={() => onOpenFile(rec.path)}
                          title={rec.path}
                        >
                          <Clock
                            size={13}
                            color={
                              isSelected
                                ? "var(--accent)"
                                : "var(--ink-muted)"
                            }
                          />
                          <span className="tree-name">{rec.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : fileTree.length === 0 ? (
              <div className="sidebar-empty">
                当前目录暂无 Markdown 笔记。
                <br />
                点击右上角新建笔记，或打开其他文件夹。
              </div>
            ) : (
              fileTree.map((node) => (
                <FileTreeItem
                  key={node.path}
                  node={node}
                  depth={0}
                  activeFilePath={activeFilePath}
                  expandedDirs={expandedDirs}
                  renamingPath={renamingPath}
                  renameDraft={renameDraft}
                  confirmDeletePath={confirmDeletePath}
                  onToggleDir={toggleDir}
                  onOpenFile={(path) => onOpenFile(path)}
                  onStartCreateInDir={(dirPath) => {
                    setExpandedDirs((prev) => new Set(prev).add(dirPath));
                    setCreateTarget({ kind: "file", parentDir: dirPath });
                    setCreateDraft("");
                  }}
                  onStartRename={(target) => {
                    setConfirmDeletePath(null);
                    setRenamingPath(target.path);
                    setRenameDraft(target.name);
                  }}
                  onRenameDraftChange={setRenameDraft}
                  onCommitRename={() => void commitRename()}
                  onCancelRename={() => {
                    setRenamingPath(null);
                    setRenameDraft("");
                  }}
                  onRequestDelete={(path) => setConfirmDeletePath(path)}
                  onConfirmDelete={(path) => {
                    setConfirmDeletePath(null);
                    void onDeleteEntry(path);
                  }}
                  onCancelDelete={() => setConfirmDeletePath(null)}
                />
              ))
            )}
          </div>
        </>
      )}

      {mode === "search" && (
        <>
          <div className="search-box-wrap">
            <div className="search-input-shell">
              <Search size={14} color="var(--ink-muted)" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder="全文搜索工作区笔记..."
                aria-label="全文搜索工作区"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onSearchQueryChange("")}
                  title="清空搜索"
                >
                  <X size={12} />
                </button>
              )}
              <button
                type="button"
                className={`search-case-btn ${caseSensitive ? "is-active" : ""}`}
                onClick={onToggleCaseSensitive}
                title="区分大小写"
                aria-pressed={caseSensitive}
              >
                Aa
              </button>
            </div>

            {searchQuery.trim() && (
              <div className="search-summary">
                {isSearching
                  ? "正在检索..."
                  : `共 ${totalSearchMatches} 处匹配，分布于 ${searchResults.length} 个文件`}
              </div>
            )}
          </div>

          <div className="sidebar-scroll">
            {!searchQuery.trim() ? (
              <div className="sidebar-empty">
                输入关键词即可在整个工作区的所有 Markdown 文档中检索正文与标题。
              </div>
            ) : !isSearching && searchResults.length === 0 ? (
              <div className="sidebar-empty">未找到匹配的内容。</div>
            ) : (
              searchResults.map((file) => (
                <div key={file.path} className="search-group">
                  <div className="search-file-title">
                    <span className="search-file-rel" title={file.relativePath}>
                      {file.relativePath}
                    </span>
                    <span className="search-count-badge">
                      {file.matches.length}
                    </span>
                  </div>
                  {file.matches.map((m, idx) => (
                    <button
                      key={`${file.path}-${m.lineNumber}-${idx}`}
                      type="button"
                      className="search-match-item"
                      onClick={() => onOpenFile(file.path, m.lineNumber)}
                    >
                      <span className="search-line-no">{m.lineNumber}</span>
                      <span className="search-line-preview">
                        {renderHighlightedLine(
                          m.lineText,
                          m.matchStart,
                          m.matchEnd
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </>
      )}

      {mode === "outline" && (
        <>
          <div className="sidebar-panel-header">
            <span className="workspace-label">文档目录</span>
            <span className="search-count-badge">{outline.length}</span>
          </div>
          <div className="sidebar-scroll">
            {outline.length === 0 ? (
              <div className="sidebar-empty">
                当前文档尚无标题。
                <br />
                输入 <code># 标题</code> 即可自动生成结构大纲。
              </div>
            ) : (
              outline.map((item) => (
                <button
                  key={`${item.index}-${item.line}`}
                  type="button"
                  className="outline-item"
                  style={{ paddingLeft: `${10 + (item.level - 1) * 14}px` }}
                  onClick={() => onJumpToHeading(item)}
                  title={`跳转到第 ${item.line} 行：${item.text}`}
                >
                  <span className="outline-level-tag">H{item.level}</span>
                  <span className="outline-text">{item.text}</span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </aside>
  );
};
