import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, FileText, Folder, Search } from "lucide-react";
import type { EditorTab, FileNode, RecentFileEntry } from "../types";

interface QuickSwitcherProps {
  open: boolean;
  tabs: EditorTab[];
  recentFiles: RecentFileEntry[];
  fileTree: FileNode[];
  activeTabId: string | null;
  onClose: () => void;
  onSelectTab: (tabId: string) => void;
  onSelectFile: (path: string) => void;
}

interface SwitcherItem {
  key: string;
  title: string;
  subtitle: string;
  badge: string;
  kind: "tab" | "recent" | "workspace";
  tabId?: string;
  path?: string;
}

function flattenTreeFiles(nodes: FileNode[]): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [];
  for (const node of nodes) {
    if (!node.isDir) {
      out.push({ name: node.name, path: node.path });
    } else if (node.children) {
      out.push(...flattenTreeFiles(node.children));
    }
  }
  return out;
}

export const QuickSwitcher: React.FC<QuickSwitcherProps> = ({
  open,
  tabs,
  recentFiles,
  fileTree,
  activeTabId,
  onClose,
  onSelectTab,
  onSelectFile,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  const items = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [];
    const seenPaths = new Set<string>();

    // 1. Open tabs
    for (const tab of tabs) {
      if (tab.path) seenPaths.add(tab.path);
      list.push({
        key: `tab:${tab.id}`,
        title: tab.title,
        subtitle: tab.path ?? "未保存草稿",
        badge: tab.id === activeTabId ? "当前标签" : "已打开",
        kind: "tab",
        tabId: tab.id,
        path: tab.path ?? undefined,
      });
    }

    // 2. Recent files
    for (const rec of recentFiles) {
      if (seenPaths.has(rec.path)) continue;
      seenPaths.add(rec.path);
      list.push({
        key: `recent:${rec.path}`,
        title: rec.name,
        subtitle: rec.path,
        badge: "最近打开",
        kind: "recent",
        path: rec.path,
      });
    }

    // 3. Workspace files
    for (const file of flattenTreeFiles(fileTree)) {
      if (seenPaths.has(file.path)) continue;
      seenPaths.add(file.path);
      list.push({
        key: `ws:${file.path}`,
        title: file.name,
        subtitle: file.path,
        badge: "工作区",
        kind: "workspace",
        path: file.path,
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 40);

    return list
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [tabs, recentFiles, fileTree, activeTabId, query]);

  useEffect(() => {
    setSelectedIndex((prev) =>
      items.length === 0 ? 0 : Math.min(prev, items.length - 1)
    );
  }, [items]);

  if (!open) return null;

  const activateItem = (item: SwitcherItem | undefined) => {
    if (!item) return;
    if (item.tabId) {
      onSelectTab(item.tabId);
    } else if (item.path) {
      onSelectFile(item.path);
    }
    onClose();
  };

  return (
    <div
      className="folio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="快速跳转文件"
      onClick={onClose}
    >
      <div
        className="quick-switcher-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIndex((i) =>
              items.length === 0 ? 0 : (i + 1) % items.length
            );
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIndex((i) =>
              items.length === 0 ? 0 : (i - 1 + items.length) % items.length
            );
          } else if (e.key === "Enter") {
            e.preventDefault();
            activateItem(items[selectedIndex]);
          }
        }}
      >
        <div className="quick-switcher-input-row">
          <Search size={15} color="var(--ink-muted)" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="输入文件名或路径快速跳转（Ctrl+P）..."
            aria-label="搜索最近打开与工作区文件"
          />
          <span className="quick-kbd">Esc</span>
        </div>

        <div className="quick-switcher-list">
          {items.length === 0 ? (
            <div className="quick-switcher-empty">没有匹配的文件</div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.key}
                type="button"
                className={`quick-switcher-item ${
                  idx === selectedIndex ? "is-selected" : ""
                }`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => activateItem(item)}
              >
                <span className="quick-item-icon">
                  {item.kind === "recent" ? (
                    <Clock size={14} />
                  ) : item.kind === "workspace" ? (
                    <Folder size={14} />
                  ) : (
                    <FileText size={14} />
                  )}
                </span>
                <span className="quick-item-meta">
                  <span className="quick-item-title">{item.title}</span>
                  <span className="quick-item-sub">{item.subtitle}</span>
                </span>
                <span className="quick-item-badge">{item.badge}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
