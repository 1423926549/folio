import React from "react";
import {
  AlignCenter,
  Code2,
  FileUp,
  Focus,
  Maximize2,
  Moon,
  PanelLeft,
  Plus,
  Save,
  Search,
  Sun,
  X,
} from "lucide-react";
import type { EditorTab, ThemeMode } from "../types";

interface TabBarProps {
  tabs: EditorTab[];
  activeTabId: string | null;
  sidebarVisible: boolean;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  theme: ThemeMode;
  onToggleSidebar: () => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
  onOpenFiles: () => void;
  onOpenQuickSwitcher: () => void;
  onToggleSourceMode: () => void;
  onToggleFocusMode: () => void;
  onToggleTypewriterMode: () => void;
  onToggleZenMode: () => void;
  onToggleTheme: () => void;
  onSaveActive: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  sidebarVisible,
  sourceMode,
  focusMode,
  typewriterMode,
  theme,
  onToggleSidebar,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onOpenFiles,
  onOpenQuickSwitcher,
  onToggleSourceMode,
  onToggleFocusMode,
  onToggleTypewriterMode,
  onToggleZenMode,
  onToggleTheme,
  onSaveActive,
}) => {
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  return (
    <header className="folio-topbar">
      <div className="topbar-left">
        <button
          type="button"
          className={`icon-btn ${sidebarVisible ? "is-active" : ""}`}
          onClick={onToggleSidebar}
          title="切换侧边栏 (Ctrl+\)"
          aria-label="切换侧边栏"
        >
          <PanelLeft size={16} />
        </button>

        <div className="tabs-scroll" role="tablist" aria-label="打开的笔记标签">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className={`editor-tab ${isActive ? "is-active" : ""}`}
                onClick={() => onSelectTab(tab.id)}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onCloseTab(tab.id);
                  }
                }}
                title={tab.path ?? tab.title}
              >
                {tab.isDirty && (
                  <span className="tab-dirty-dot" aria-label="未保存修改" />
                )}
                <span className="tab-title">{tab.title}</span>
                <button
                  type="button"
                  className="tab-close-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  title="关闭标签页 (Ctrl+W)"
                  aria-label={`关闭 ${tab.title}`}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          className="icon-btn"
          onClick={onNewTab}
          title="新建笔记标签页 (Ctrl+N)"
          aria-label="新建笔记"
        >
          <Plus size={16} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenFiles}
          title="打开文件 (Ctrl+O)"
          aria-label="打开文件"
        >
          <FileUp size={15} />
        </button>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenQuickSwitcher}
          title="快速跳转文件 (Ctrl+P)"
          aria-label="快速跳转"
        >
          <Search size={15} />
        </button>

        <button
          type="button"
          className={`icon-btn ${sourceMode ? "is-active" : ""}`}
          onClick={onToggleSourceMode}
          title="源码模式 (Ctrl+/)"
          aria-label="切换源码模式"
          aria-pressed={sourceMode}
        >
          <Code2 size={16} />
        </button>

        <button
          type="button"
          className={`icon-btn ${focusMode ? "is-active" : ""}`}
          onClick={onToggleFocusMode}
          title="专注模式 (Alt+F)"
          aria-label="切换专注模式"
          aria-pressed={focusMode}
        >
          <Focus size={16} />
        </button>

        <button
          type="button"
          className={`icon-btn ${typewriterMode ? "is-active" : ""}`}
          onClick={onToggleTypewriterMode}
          title="打字机模式 (Alt+T)"
          aria-label="切换打字机模式"
          aria-pressed={typewriterMode}
        >
          <AlignCenter size={16} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleZenMode}
          title="禅模式 (Alt+Z)"
          aria-label="进入禅模式"
        >
          <Maximize2 size={15} />
        </button>

        <div className="mode-divider" />

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={
            theme === "dark"
              ? "切换到暖纸浅色 (Alt+D)"
              : "切换到墨夜深色 (Alt+D)"
          }
          aria-label="切换主题"
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className={`icon-btn ${activeTab?.isDirty ? "is-active" : ""}`}
          onClick={onSaveActive}
          disabled={!activeTab}
          title="保存当前文档 (Ctrl+S)"
          aria-label="保存"
        >
          <Save size={15} />
        </button>
      </div>
    </header>
  );
};
