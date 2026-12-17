import React from "react";
import type { EditorTab } from "../types";
import type { DocStats } from "../utils/stats";

interface StatusBarProps {
  workspaceRoot: string;
  activeTab: EditorTab | null;
  stats: DocStats;
  sourceMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  autoSave: boolean;
  onToggleAutoSave: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  workspaceRoot,
  activeTab,
  stats,
  sourceMode,
  focusMode,
  typewriterMode,
  autoSave,
  onToggleAutoSave,
}) => {
  const displayPath = activeTab?.path || workspaceRoot || "单文件模式";

  return (
    <footer className="folio-statusbar">
      <div className="statusbar-group">
        <span className="status-path" title={displayPath}>
          {displayPath}
        </span>

        {activeTab && (
          <span className="status-save-badge">
            <span
              className={`status-dot ${activeTab.isDirty ? "is-dirty" : ""}`}
            />
            {activeTab.isDirty ? "未保存" : "已保存"}
          </span>
        )}

        <button
          type="button"
          className={`status-autosave-btn ${autoSave ? "is-on" : ""}`}
          onClick={onToggleAutoSave}
          title="切换停笔 1.5 秒自动保存（仅对已保存过路径的文件生效）"
        >
          自动保存：{autoSave ? "开" : "关"}
        </button>

        {sourceMode && <span className="mode-badge">源码</span>}
        {focusMode && <span className="mode-badge">专注</span>}
        {typewriterMode && <span className="mode-badge">打字机</span>}
      </div>

      <div className="statusbar-group">
        <span>{stats.words} 字</span>
        <span>{stats.characters} 字符</span>
        <span>
          {stats.readingMinutes > 0
            ? `约 ${stats.readingMinutes} 分钟`
            : "0 分钟"}
        </span>
      </div>
    </footer>
  );
};
