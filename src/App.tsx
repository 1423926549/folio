import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FilePlus, FileUp, FolderOpen, Minimize2 } from "lucide-react";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
} from "./components/MarkdownEditor";
import { QuickSwitcher } from "./components/QuickSwitcher";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TabBar } from "./components/TabBar";
import { WELCOME_MARKDOWN } from "./data/welcomeDoc";
import {
  basenamePath,
  clearImageDataUrlCache,
  copyImageToAssets,
  createDirectory,
  createFile,
  deleteEntry,
  DEMO_WORKSPACE_ROOT,
  dirnamePath,
  getFileMtime,
  getStartupFiles,
  isTauriRuntime,
  joinPath,
  pickFilesDialog,
  pickFolderDialog,
  pickImageDialog,
  readTextFile,
  readWorkspaceTree,
  renameEntry,
  saveFileDialog,
  savePastedImage,
  searchWorkspace,
  writeTextFile,
} from "./services/workspace";
import type {
  EditorTab,
  FileNode,
  JumpRequest,
  OutlineItem,
  RecentFileEntry,
  SearchFileResult,
  SidebarMode,
  ThemeMode,
} from "./types";
import { extractOutline } from "./utils/outline";
import { computeDocStats } from "./utils/stats";

const THEME_STORAGE_KEY = "folio.theme";
const WORKSPACE_STORAGE_KEY = "folio.workspaceRoot";
const RECENT_FILES_STORAGE_KEY = "folio.recentFiles";
const AUTO_SAVE_STORAGE_KEY = "folio.autoSave";
const SESSION_STORAGE_KEY = "folio.session";
const MAX_RECENT_FILES = 30;

let tabCounter = 0;
function nextTabId(): string {
  tabCounter += 1;
  return `tab-${tabCounter}`;
}

function findFirstMarkdownFile(nodes: FileNode[]): string | null {
  for (const node of nodes) {
    if (!node.isDir) return node.path;
    if (node.children) {
      const nested = findFirstMarkdownFile(node.children);
      if (nested) return nested;
    }
  }
  return null;
}

function isSupportedMarkdownFile(filePath: string): boolean {
  return /\.(md|markdown|mdx|txt)$/i.test(filePath);
}

function isSupportedImageFile(filePath: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i.test(filePath);
}

function isSameOrInsideDir(targetPath: string, dirPath: string): boolean {
  const normTarget = targetPath.replace(/\\/g, "/");
  const normDir = dirPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return normTarget === normDir || normTarget.startsWith(`${normDir}/`);
}

function replacePathPrefix(
  targetPath: string,
  oldPrefix: string,
  newPrefix: string
): string {
  const sep = targetPath.includes("\\") ? "\\" : "/";
  const cleanOld = oldPrefix.replace(/[\\/]+$/, "");
  const cleanNew = newPrefix.replace(/[\\/]+$/, "");
  if (targetPath === cleanOld) return cleanNew;
  if (
    targetPath.startsWith(`${cleanOld}/`) ||
    targetPath.startsWith(`${cleanOld}\\`)
  ) {
    const rest = targetPath.slice(cleanOld.length + 1);
    return `${cleanNew}${sep}${rest}`;
  }
  return targetPath;
}

function loadRecentFiles(): RecentFileEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentFileEntry =>
          item &&
          typeof item.path === "string" &&
          typeof item.name === "string" &&
          typeof item.lastOpenedAt === "number"
      )
      .slice(0, MAX_RECENT_FILES);
  } catch {
    return [];
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("无法读取剪贴板图片内容"));
      }
    };
    reader.onerror = () => reject(new Error("读取剪贴板图片失败"));
    reader.readAsDataURL(file);
  });
}

interface ToastState {
  message: string;
  isError?: boolean;
}

export const App: React.FC = () => {
  const isTauri = useMemo(() => isTauriRuntime(), []);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === "dark"
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  });

  const [workspaceRoot, setWorkspaceRoot] = useState<string>(() => {
    if (!isTauri) return DEMO_WORKSPACE_ROOT;
    try {
      return localStorage.getItem(WORKSPACE_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });

  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(() =>
    loadRecentFiles()
  );

  const [autoSave, setAutoSave] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_SAVE_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  });

  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("files");

  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchFileResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [sourceMode, setSourceMode] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [typewriterMode, setTypewriterMode] = useState(false);
  const [zenMode, setZenMode] = useState(false);

  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findWithReplace, setFindWithReplace] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [exitModalOpen, setExitModalOpen] = useState(false);

  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);

  const tabsRef = useRef<EditorTab[]>(tabs);
  tabsRef.current = tabs;

  const savingPathsRef = useRef<Set<string>>(new Set());
  const allowCloseRef = useRef(false);
  const initializedSessionRef = useRef(false);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  const recordRecentFile = useCallback((filePath: string) => {
    setRecentFiles((prev) => {
      const next: RecentFileEntry[] = [
        {
          path: filePath,
          name: basenamePath(filePath),
          lastOpenedAt: Date.now(),
        },
        ...prev.filter((item) => item.path !== filePath),
      ].slice(0, MAX_RECENT_FILES);
      try {
        localStorage.setItem(RECENT_FILES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleClearRecentFiles = useCallback(() => {
    setRecentFiles([]);
    try {
      localStorage.removeItem(RECENT_FILES_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  // Sync theme attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(autoSave));
    } catch {
      // Ignore
    }
  }, [autoSave]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  // Persist open file session once startup initialization finishes
  useEffect(() => {
    if (!isTauri || !initializedSessionRef.current) return;
    const openPaths = tabs
      .map((t) => t.path)
      .filter((p): p is string => Boolean(p));
    const activePath = activeTab?.path ?? null;
    try {
      localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ openPaths, activePath })
      );
    } catch {
      // Ignore
    }
  }, [isTauri, tabs, activeTab]);

  const outline = useMemo(
    () => (activeTab ? extractOutline(activeTab.content) : []),
    [activeTab]
  );

  const stats = useMemo(
    () => computeDocStats(activeTab?.content ?? ""),
    [activeTab]
  );

  const loadWorkspace = useCallback(
    async (root: string, autoOpenFirst = false): Promise<FileNode[]> => {
      if (!root) {
        setFileTree([]);
        return [];
      }
      try {
        const tree = await readWorkspaceTree(root);
        setFileTree(tree);
        if (autoOpenFirst) {
          const preferred = !isTauri
            ? `${DEMO_WORKSPACE_ROOT}/Welcome.md`
            : findFirstMarkdownFile(tree);
          if (preferred) {
            const [content, stamp] = await Promise.all([
              readTextFile(preferred),
              getFileMtime(preferred),
            ]);
            const id = nextTabId();
            setTabs([
              {
                id,
                title: basenamePath(preferred),
                path: preferred,
                content,
                savedContent: content,
                isDirty: false,
                fileStamp: stamp,
              },
            ]);
            setActiveTabId(id);
            recordRecentFile(preferred);
          }
        }
        return tree;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "加载工作区目录失败",
          true
        );
        if (isTauri) {
          try {
            localStorage.removeItem(WORKSPACE_STORAGE_KEY);
          } catch {
            // Ignore
          }
          setWorkspaceRoot("");
        }
        setFileTree([]);
        return [];
      }
    },
    [isTauri, showToast, recordRecentFile]
  );

  const openFilesByPath = useCallback(
    async (paths: string[], silentMissing = false) => {
      if (paths.length === 0) return;

      const existingMap = new Map<string, string>();
      for (const tab of tabsRef.current) {
        if (tab.path) existingMap.set(tab.path, tab.id);
      }

      const addedTabs: EditorTab[] = [];
      let lastTabId: string | null = null;

      for (const filePath of paths) {
        const existingId = existingMap.get(filePath);
        if (existingId) {
          lastTabId = existingId;
          recordRecentFile(filePath);
          continue;
        }
        try {
          const [content, stamp] = await Promise.all([
            readTextFile(filePath),
            getFileMtime(filePath),
          ]);
          const id = nextTabId();
          existingMap.set(filePath, id);
          addedTabs.push({
            id,
            title: basenamePath(filePath),
            path: filePath,
            content,
            savedContent: content,
            isDirty: false,
            fileStamp: stamp,
          });
          lastTabId = id;
          recordRecentFile(filePath);
        } catch (err) {
          if (!silentMissing) {
            showToast(
              err instanceof Error
                ? err.message
                : `读取文件失败：${basenamePath(filePath)}`,
              true
            );
          }
        }
      }

      if (addedTabs.length > 0) {
        setTabs((prev) => [...prev, ...addedTabs]);
      }
      if (lastTabId) {
        setActiveTabId(lastTabId);
      }
    },
    [showToast, recordRecentFile]
  );

  // Initial startup load: startup args -> saved session -> saved workspace -> welcome tab
  useEffect(() => {
    void (async () => {
      if (isTauri) {
        const startupFiles = await getStartupFiles().catch(() => []);
        if (startupFiles.length > 0) {
          setWorkspaceRoot("");
          setFileTree([]);
          await openFilesByPath(startupFiles);
          initializedSessionRef.current = true;
          return;
        }

        let sessionPaths: string[] = [];
        let sessionActive: string | null = null;
        try {
          const rawSession = localStorage.getItem(SESSION_STORAGE_KEY);
          if (rawSession) {
            const parsed = JSON.parse(rawSession);
            if (Array.isArray(parsed?.openPaths)) {
              sessionPaths = parsed.openPaths.filter(
                (p: unknown): p is string => typeof p === "string"
              );
            }
            if (typeof parsed?.activePath === "string") {
              sessionActive = parsed.activePath;
            }
          }
        } catch {
          // Ignore invalid session
        }

        if (workspaceRoot) {
          await loadWorkspace(workspaceRoot, sessionPaths.length === 0);
        }

        if (sessionPaths.length > 0) {
          await openFilesByPath(sessionPaths, true);
          if (sessionActive) {
            const matched = tabsRef.current.find(
              (t) => t.path === sessionActive
            );
            if (matched) setActiveTabId(matched.id);
          }
        } else if (!workspaceRoot) {
          const id = nextTabId();
          setTabs([
            {
              id,
              title: "欢迎使用 Folio.md",
              path: null,
              content: WELCOME_MARKDOWN,
              savedContent: WELCOME_MARKDOWN,
              isDirty: false,
            },
          ]);
          setActiveTabId(id);
        }

        initializedSessionRef.current = true;
        return;
      }

      // Non-Tauri browser preview
      await loadWorkspace(workspaceRoot || DEMO_WORKSPACE_ROOT, true);
      initializedSessionRef.current = true;
    })();
    // Run only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to single-instance second-launch file arguments
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    listen<string[]>("folio://open-files", (event) => {
      if (Array.isArray(event.payload) && event.payload.length > 0) {
        void openFilesByPath(event.payload);
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTauri, openFilesByPath]);

  const insertImageAssetAtCursor = useCallback(
    (alt: string, relativePath: string) => {
      const snippet = `![${alt}](${relativePath})`;
      if (editorRef.current) {
        editorRef.current.insertTextAtCursor(snippet);
      } else if (activeTab) {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === activeTab.id
              ? {
                  ...tab,
                  content: `${tab.content}${tab.content.endsWith("\n") ? "" : "\n"}${snippet}\n`,
                  isDirty: true,
                }
              : tab
          )
        );
      }
    },
    [activeTab]
  );

  // Tauri native drag-and-drop for opening Markdown files OR importing dropped images
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const mdFiles = event.payload.paths.filter(isSupportedMarkdownFile);
        const imgFiles = event.payload.paths.filter(isSupportedImageFile);

        if (mdFiles.length > 0) {
          void openFilesByPath(mdFiles);
        }

        if (imgFiles.length > 0) {
          const currentTab = tabsRef.current.find((t) => t.id === activeTabId);
          if (!currentTab) {
            showToast("请先打开一篇笔记再拖入图片", true);
            return;
          }
          void (async () => {
            for (const imgPath of imgFiles) {
              try {
                const saved = await copyImageToAssets(
                  imgPath,
                  currentTab.path,
                  workspaceRoot
                );
                const stem =
                  saved.fileName.replace(/\.[^.]+$/, "") || "image";
                insertImageAssetAtCursor(stem, saved.relativePath);
                showToast(`已导入图片：${saved.fileName}`);
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : "导入图片失败",
                  true
                );
              }
            }
          })();
        } else if (mdFiles.length === 0 && event.payload.paths.length > 0) {
          showToast("请拖入 .md / .markdown / .txt 或图片文件", true);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [
    isTauri,
    activeTabId,
    workspaceRoot,
    openFilesByPath,
    insertImageAssetAtCursor,
    showToast,
  ]);

  const refreshTree = useCallback(async () => {
    if (!workspaceRoot) return;
    await loadWorkspace(workspaceRoot, false);
  }, [workspaceRoot, loadWorkspace]);

  const handleOpenFiles = useCallback(async () => {
    try {
      const selected = await pickFilesDialog();
      if (selected.length === 0) return;
      await openFilesByPath(selected);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "打开文件失败",
        true
      );
    }
  }, [openFilesByPath, showToast]);

  const handleCloseFolder = useCallback(() => {
    setWorkspaceRoot("");
    setFileTree([]);
    if (isTauri) {
      try {
        localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    showToast("已关闭工作区文件夹");
  }, [isTauri, showToast]);

  const handleOpenFolder = useCallback(async () => {
    try {
      const selected = await pickFolderDialog();
      if (!selected) return;
      setWorkspaceRoot(selected);
      if (isTauri) {
        try {
          localStorage.setItem(WORKSPACE_STORAGE_KEY, selected);
        } catch {
          // Ignore
        }
      }
      await loadWorkspace(selected, true);
      setSidebarVisible(true);
      setSidebarMode("files");
      showToast(`已打开工作区：${basenamePath(selected)}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "打开文件夹失败",
        true
      );
    }
  }, [isTauri, loadWorkspace, showToast]);

  const handleOpenFile = useCallback(
    async (filePath: string, line?: number) => {
      await openFilesByPath([filePath]);
      if (line && line > 0) {
        setJumpRequest({ index: -1, line, nonce: Date.now() });
      }
    },
    [openFilesByPath]
  );

  const handleNewTab = useCallback(() => {
    const id = nextTabId();
    const untitledCount = tabs.filter((t) => t.path === null).length + 1;
    const title =
      untitledCount === 1 ? "未命名.md" : `未命名-${untitledCount}.md`;
    const newTab: EditorTab = {
      id,
      title,
      path: null,
      content: "",
      savedContent: "",
      isDirty: false,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(id);
  }, [tabs]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.id === tabId);
      if (target?.isDirty) {
        const confirmed = window.confirm(
          `「${target.title}」有未保存的更改，确定要关闭吗？`
        );
        if (!confirmed) return;
      }

      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId);
        const next = prev.filter((t) => t.id !== tabId);
        if (activeTabId === tabId) {
          if (next.length === 0) {
            setActiveTabId(null);
          } else {
            const fallback = next[Math.min(idx, next.length - 1)];
            setActiveTabId(fallback.id);
          }
        }
        return next;
      });
    },
    [tabs, activeTabId]
  );

  const handleEditorChange = useCallback((tabId: string, newMarkdown: string) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        if (tab.content === newMarkdown) return tab;
        return {
          ...tab,
          content: newMarkdown,
          isDirty: newMarkdown !== tab.savedContent,
        };
      })
    );
  }, []);

  const saveTab = useCallback(
    async (
      tab: EditorTab,
      silentToast = false,
      contentOverride?: string
    ): Promise<boolean> => {
      try {
        const contentToSave = contentOverride ?? tab.content;
        let targetPath = tab.path;
        if (!targetPath) {
          const defaultTarget = workspaceRoot
            ? joinPath(workspaceRoot, tab.title)
            : tab.title;
          targetPath = await saveFileDialog(defaultTarget);
          if (!targetPath) return false;
        }

        savingPathsRef.current.add(targetPath);
        await writeTextFile(targetPath, contentToSave);
        const stamp = await getFileMtime(targetPath);
        savingPathsRef.current.delete(targetPath);

        const savedTitle = basenamePath(targetPath);

        setTabs((prev) =>
          prev.map((t) =>
            t.id === tab.id
              ? {
                  ...t,
                  path: targetPath,
                  title: savedTitle,
                  content: contentOverride !== undefined ? contentToSave : t.content,
                  savedContent: contentToSave,
                  isDirty:
                    contentOverride !== undefined
                      ? false
                      : t.content !== contentToSave,
                  fileStamp: stamp,
                  externalConflict: false,
                }
              : t
          )
        );

        recordRecentFile(targetPath);

        if (workspaceRoot && isSameOrInsideDir(targetPath, workspaceRoot)) {
          await refreshTree();
        }
        if (!silentToast) {
          showToast(`已保存：${savedTitle}`);
        }
        return true;
      } catch (err) {
        if (tab.path) savingPathsRef.current.delete(tab.path);
        showToast(
          err instanceof Error ? err.message : "保存文件失败",
          true
        );
        return false;
      }
    },
    [workspaceRoot, refreshTree, showToast, recordRecentFile]
  );

  const handleSaveActive = useCallback(async () => {
    if (!activeTab) return;
    editorRef.current?.flushPendingEdits();
    const latestContent =
      editorRef.current?.getMarkdown() ?? activeTab.content;
    await saveTab(activeTab, false, latestContent);
  }, [activeTab, saveTab]);

  // Debounced auto-save for file-backed dirty tabs without external conflict
  useEffect(() => {
    if (
      !autoSave ||
      !activeTab ||
      !activeTab.path ||
      !activeTab.isDirty ||
      activeTab.externalConflict
    ) {
      return;
    }

    const tabSnapshot = activeTab;
    const timer = window.setTimeout(() => {
      void saveTab(tabSnapshot, true);
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [autoSave, activeTab, saveTab]);

  // External file change watcher (poll every 3s + check on window focus)
  const checkExternalChanges = useCallback(async () => {
    const fileTabs = tabsRef.current.filter((t) => t.path !== null);
    if (fileTabs.length === 0) return;

    for (const tab of fileTabs) {
      const path = tab.path!;
      if (savingPathsRef.current.has(path)) continue;
      const stamp = await getFileMtime(path);
      if (!stamp) continue;
      if (
        tab.fileStamp &&
        stamp.mtimeMs === tab.fileStamp.mtimeMs &&
        stamp.size === tab.fileStamp.size
      ) {
        continue;
      }
      if (!tab.fileStamp) {
        setTabs((prev) =>
          prev.map((t) => (t.id === tab.id ? { ...t, fileStamp: stamp } : t))
        );
        continue;
      }

      try {
        const diskContent = await readTextFile(path);
        if (diskContent === tab.content) {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tab.id
                ? {
                    ...t,
                    savedContent: diskContent,
                    isDirty: false,
                    fileStamp: stamp,
                    externalConflict: false,
                  }
                : t
            )
          );
        } else if (!tab.isDirty) {
          clearImageDataUrlCache();
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tab.id
                ? {
                    ...t,
                    content: diskContent,
                    savedContent: diskContent,
                    isDirty: false,
                    fileStamp: stamp,
                    externalConflict: false,
                  }
                : t
            )
          );
          showToast(`已同步外部修改：${tab.title}`);
        } else if (!tab.externalConflict) {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tab.id ? { ...t, externalConflict: true } : t
            )
          );
        }
      } catch {
        // Ignore transient read errors while external writer finishes
      }
    }
  }, [showToast]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void checkExternalChanges();
    }, 3000);
    const onFocus = () => {
      void checkExternalChanges();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [checkExternalChanges]);

  const handleReloadFromDisk = useCallback(async () => {
    if (!activeTab?.path) return;
    try {
      clearImageDataUrlCache();
      const [diskContent, stamp] = await Promise.all([
        readTextFile(activeTab.path),
        getFileMtime(activeTab.path),
      ]);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                content: diskContent,
                savedContent: diskContent,
                isDirty: false,
                fileStamp: stamp,
                externalConflict: false,
              }
            : t
        )
      );
      showToast(`已重新加载：${activeTab.title}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "重新加载失败",
        true
      );
    }
  }, [activeTab, showToast]);

  const handleKeepLocalContent = useCallback(async () => {
    if (!activeTab?.path) return;
    const stamp = await getFileMtime(activeTab.path);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, fileStamp: stamp ?? t.fileStamp, externalConflict: false }
          : t
      )
    );
  }, [activeTab]);

  // Clipboard image paste -> save into assets/ -> insert relative Markdown image
  const handlePasteImage = useCallback(
    async (file: File) => {
      if (!activeTab) return;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const saved = await savePastedImage(
          activeTab.path,
          workspaceRoot,
          file.name || "image.png",
          dataUrl
        );
        insertImageAssetAtCursor("image", saved.relativePath);
        showToast(`图片已保存到 assets/${saved.fileName}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "保存粘贴图片失败",
          true
        );
      }
    },
    [activeTab, workspaceRoot, insertImageAssetAtCursor, showToast]
  );

  // Toolbar image picker -> copy into assets/ -> insert relative Markdown image
  const handlePickAndInsertImage = useCallback(async () => {
    if (!activeTab) return;
    if (!isTauri) {
      editorRef.current?.insertTextAtCursor("![图片描述](https://)");
      return;
    }
    try {
      const picked = await pickImageDialog();
      if (!picked) return;
      const saved = await copyImageToAssets(
        picked,
        activeTab.path,
        workspaceRoot
      );
      const stem = saved.fileName.replace(/\.[^.]+$/, "") || "image";
      insertImageAssetAtCursor(stem, saved.relativePath);
      showToast(`已导入图片：${saved.fileName}`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "插入图片失败",
        true
      );
    }
  }, [activeTab, isTauri, workspaceRoot, insertImageAssetAtCursor, showToast]);

  // Tauri window close interception when unsaved dirty tabs exist
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    getCurrentWindow()
      .onCloseRequested((event) => {
        if (allowCloseRef.current) return;
        if (tabsRef.current.some((t) => t.isDirty)) {
          event.preventDefault();
          setExitModalOpen(true);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTauri]);

  const handleSaveAllAndExit = useCallback(async () => {
    editorRef.current?.flushPendingEdits();
    const latestActiveContent = editorRef.current?.getMarkdown();
    const dirtyTabs = tabsRef.current.filter((t) => t.isDirty);
    for (const tab of dirtyTabs) {
      const override =
        tab.id === activeTabId ? latestActiveContent : undefined;
      const ok = await saveTab(tab, true, override);
      if (!ok) {
        return;
      }
    }
    setExitModalOpen(false);
    allowCloseRef.current = true;
    await getCurrentWindow().destroy();
  }, [activeTabId, saveTab]);

  const handleDiscardAndExit = useCallback(async () => {
    setExitModalOpen(false);
    allowCloseRef.current = true;
    await getCurrentWindow().destroy();
  }, []);

  const handleCreateFile = useCallback(
    async (parentDir: string, rawName: string) => {
      if (!parentDir) {
        showToast("请先打开一个本地工作区文件夹", true);
        return;
      }
      const hasExt = /\.(md|markdown|mdx|txt)$/i.test(rawName);
      const fileName = hasExt ? rawName : `${rawName}.md`;
      const fullPath = joinPath(parentDir, fileName);
      const heading = fileName.replace(/\.(md|markdown|mdx|txt)$/i, "");
      const initial = `# ${heading}\n\n`;

      try {
        await createFile(fullPath, initial);
        await refreshTree();
        await handleOpenFile(fullPath);
        showToast(`已创建：${fileName}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "新建文件失败",
          true
        );
      }
    },
    [refreshTree, handleOpenFile, showToast]
  );

  const handleCreateFolder = useCallback(
    async (parentDir: string, folderName: string) => {
      if (!parentDir) {
        showToast("请先打开一个本地工作区文件夹", true);
        return;
      }
      try {
        await createDirectory(joinPath(parentDir, folderName));
        await refreshTree();
        showToast(`已创建文件夹：${folderName}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "新建文件夹失败",
          true
        );
      }
    },
    [refreshTree, showToast]
  );

  const handleRenameEntry = useCallback(
    async (oldPath: string, newName: string) => {
      const parent = dirnamePath(oldPath);
      const newPath = parent ? joinPath(parent, newName) : newName;
      try {
        await renameEntry(oldPath, newPath);
        setTabs((prev) =>
          prev.map((tab) => {
            if (!tab.path || !isSameOrInsideDir(tab.path, oldPath)) {
              return tab;
            }
            const updatedPath = replacePathPrefix(tab.path, oldPath, newPath);
            return {
              ...tab,
              path: updatedPath,
              title: basenamePath(updatedPath),
            };
          })
        );
        setRecentFiles((prev) =>
          prev.map((r) =>
            isSameOrInsideDir(r.path, oldPath)
              ? {
                  ...r,
                  path: replacePathPrefix(r.path, oldPath, newPath),
                  name: basenamePath(
                    replacePathPrefix(r.path, oldPath, newPath)
                  ),
                }
              : r
          )
        );
        await refreshTree();
        showToast(`已重命名为：${newName}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "重命名失败",
          true
        );
      }
    },
    [refreshTree, showToast]
  );

  const handleDeleteEntry = useCallback(
    async (targetPath: string) => {
      try {
        await deleteEntry(targetPath);
        setTabs((prev) => {
          const remaining = prev.filter(
            (tab) => !tab.path || !isSameOrInsideDir(tab.path, targetPath)
          );
          if (
            activeTabId &&
            !remaining.some((tab) => tab.id === activeTabId)
          ) {
            setActiveTabId(remaining[0]?.id ?? null);
          }
          return remaining;
        });
        setRecentFiles((prev) =>
          prev.filter((r) => !isSameOrInsideDir(r.path, targetPath))
        );
        await refreshTree();
        showToast(`已删除：${basenamePath(targetPath)}`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "删除失败",
          true
        );
      }
    },
    [activeTabId, refreshTree, showToast]
  );

  // Debounced workspace full-text search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || !workspaceRoot) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchWorkspace(
          workspaceRoot,
          trimmed,
          caseSensitive
        );
        if (!cancelled) {
          setSearchResults(results);
        }
      } catch {
        if (!cancelled) {
          setSearchResults([]);
        }
      } finally {
        if (!cancelled) {
          setIsSearching(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, caseSensitive, workspaceRoot]);

  const handleJumpToHeading = useCallback((item: OutlineItem) => {
    setJumpRequest({
      index: item.index,
      line: item.line,
      nonce: Date.now(),
    });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === "Escape") {
        if (exitModalOpen) {
          e.preventDefault();
          setExitModalOpen(false);
          return;
        }
        if (quickSwitcherOpen) {
          e.preventDefault();
          setQuickSwitcherOpen(false);
          return;
        }
        if (zenMode && !findBarOpen) {
          e.preventDefault();
          setZenMode(false);
          return;
        }
      }

      if (mod && !e.shiftKey && key === "p") {
        e.preventDefault();
        setQuickSwitcherOpen((v) => !v);
        return;
      }

      if (mod && !e.shiftKey && key === "f") {
        e.preventDefault();
        if (activeTab) {
          setFindWithReplace(false);
          setFindBarOpen(true);
        }
        return;
      }

      if (mod && !e.shiftKey && key === "h") {
        e.preventDefault();
        if (activeTab) {
          setFindWithReplace(true);
          setFindBarOpen(true);
        }
        return;
      }

      if (mod && !e.shiftKey && key === "s") {
        e.preventDefault();
        void handleSaveActive();
        return;
      }

      if (mod && !e.shiftKey && key === "o") {
        e.preventDefault();
        void handleOpenFiles();
        return;
      }

      if (mod && e.shiftKey && key === "o") {
        e.preventDefault();
        void handleOpenFolder();
        return;
      }

      if (mod && !e.shiftKey && key === "n") {
        e.preventDefault();
        handleNewTab();
        return;
      }

      if (mod && !e.shiftKey && key === "w") {
        if (activeTabId) {
          e.preventDefault();
          handleCloseTab(activeTabId);
        }
        return;
      }

      if ((mod && !e.shiftKey && e.key === "\\") || (mod && e.shiftKey && key === "l")) {
        e.preventDefault();
        if (zenMode) {
          setZenMode(false);
          setSidebarVisible(true);
        } else {
          setSidebarVisible((v) => !v);
        }
        return;
      }

      if (mod && e.shiftKey && key === "f") {
        e.preventDefault();
        setZenMode(false);
        setSidebarVisible(true);
        setSidebarMode("search");
        return;
      }

      if (mod && e.key === "/") {
        e.preventDefault();
        setSourceMode((v) => !v);
        return;
      }

      if (e.altKey && !mod && key === "f") {
        e.preventDefault();
        setFocusMode((v) => !v);
        return;
      }

      if (e.altKey && !mod && key === "t") {
        e.preventDefault();
        setTypewriterMode((v) => !v);
        return;
      }

      if (e.altKey && !mod && key === "z") {
        e.preventDefault();
        setZenMode((v) => !v);
        return;
      }

      if (e.altKey && !mod && key === "d") {
        e.preventDefault();
        setTheme((t) => (t === "light" ? "dark" : "light"));
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    zenMode,
    findBarOpen,
    quickSwitcherOpen,
    exitModalOpen,
    activeTab,
    activeTabId,
    handleSaveActive,
    handleOpenFiles,
    handleOpenFolder,
    handleNewTab,
    handleCloseTab,
  ]);

  const dirtyCount = useMemo(
    () => tabs.filter((t) => t.isDirty).length,
    [tabs]
  );

  return (
    <div className={`folio-shell ${zenMode ? "is-zen" : ""}`}>
      {!zenMode && (
        <Sidebar
          visible={sidebarVisible}
          mode={sidebarMode}
          isTauri={isTauri}
          workspaceRoot={workspaceRoot}
          fileTree={fileTree}
          recentFiles={recentFiles}
          activeFilePath={activeTab?.path ?? null}
          searchQuery={searchQuery}
          caseSensitive={caseSensitive}
          searchResults={searchResults}
          isSearching={isSearching}
          outline={outline}
          onChangeMode={setSidebarMode}
          onOpenFiles={() => void handleOpenFiles()}
          onOpenFolder={() => void handleOpenFolder()}
          onCloseFolder={handleCloseFolder}
          onRefreshTree={() => void refreshTree()}
          onOpenFile={(path, line) => void handleOpenFile(path, line)}
          onClearRecentFiles={handleClearRecentFiles}
          onCreateFile={handleCreateFile}
          onCreateFolder={handleCreateFolder}
          onRenameEntry={handleRenameEntry}
          onDeleteEntry={handleDeleteEntry}
          onSearchQueryChange={setSearchQuery}
          onToggleCaseSensitive={() => setCaseSensitive((v) => !v)}
          onJumpToHeading={handleJumpToHeading}
        />
      )}

      <main className="folio-main">
        {!zenMode ? (
          <TabBar
            tabs={tabs}
            activeTabId={activeTabId}
            sidebarVisible={sidebarVisible}
            sourceMode={sourceMode}
            focusMode={focusMode}
            typewriterMode={typewriterMode}
            theme={theme}
            onToggleSidebar={() => setSidebarVisible((v) => !v)}
            onSelectTab={setActiveTabId}
            onCloseTab={handleCloseTab}
            onNewTab={handleNewTab}
            onOpenFiles={() => void handleOpenFiles()}
            onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
            onToggleSourceMode={() => setSourceMode((v) => !v)}
            onToggleFocusMode={() => setFocusMode((v) => !v)}
            onToggleTypewriterMode={() => setTypewriterMode((v) => !v)}
            onToggleZenMode={() => setZenMode(true)}
            onToggleTheme={() =>
              setTheme((t) => (t === "light" ? "dark" : "light"))
            }
            onSaveActive={() => void handleSaveActive()}
          />
        ) : (
          <button
            type="button"
            className="zen-exit-btn"
            onClick={() => setZenMode(false)}
            title="退出禅模式 (Alt+Z / Esc)"
          >
            <Minimize2 size={13} />
            <span>退出禅模式</span>
          </button>
        )}

        {activeTab ? (
          <MarkdownEditor
            ref={editorRef}
            tabId={activeTab.id}
            content={activeTab.content}
            notePath={activeTab.path}
            workspaceRoot={workspaceRoot}
            theme={theme}
            sourceMode={sourceMode}
            focusMode={focusMode}
            typewriterMode={typewriterMode}
            jumpRequest={jumpRequest}
            findBarOpen={findBarOpen}
            findWithReplace={findWithReplace}
            externalConflict={activeTab.externalConflict}
            onCloseFindBar={() => setFindBarOpen(false)}
            onChange={handleEditorChange}
            onPasteImage={handlePasteImage}
            onInsertImage={() => void handlePickAndInsertImage()}
            onReloadFromDisk={() => void handleReloadFromDisk()}
            onKeepLocalContent={() => void handleKeepLocalContent()}
          />
        ) : (
          <div className="empty-editor-state">
            <div
              style={{
                fontSize: "18px",
                fontWeight: 600,
                color: "var(--ink-primary)",
              }}
            >
              纸墨已备，静候落笔
            </div>
            <div style={{ fontSize: "13.5px" }}>
              可直接打开或拖入单个 Markdown 文件，或按需打开本地文件夹
            </div>
            <div className="empty-actions">
              <button
                type="button"
                className="primary-pill-btn"
                onClick={() => void handleOpenFiles()}
              >
                <FileUp size={15} />
                <span>打开文件</span>
              </button>
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={handleNewTab}
              >
                <FilePlus size={15} />
                <span>新建笔记</span>
              </button>
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={() => void handleOpenFolder()}
              >
                <FolderOpen size={15} />
                <span>打开文件夹</span>
              </button>
            </div>
          </div>
        )}

        {!zenMode && (
          <StatusBar
            workspaceRoot={workspaceRoot}
            activeTab={activeTab}
            stats={stats}
            sourceMode={sourceMode}
            focusMode={focusMode}
            typewriterMode={typewriterMode}
            autoSave={autoSave}
            onToggleAutoSave={() => setAutoSave((v) => !v)}
          />
        )}
      </main>

      <QuickSwitcher
        open={quickSwitcherOpen}
        tabs={tabs}
        recentFiles={recentFiles}
        fileTree={fileTree}
        activeTabId={activeTabId}
        onClose={() => setQuickSwitcherOpen(false)}
        onSelectTab={setActiveTabId}
        onSelectFile={(path) => void handleOpenFile(path)}
      />

      {exitModalOpen && (
        <div
          className="folio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="未保存更改确认"
          onClick={() => setExitModalOpen(false)}
        >
          <div
            className="exit-confirm-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="exit-confirm-title">有未保存的文档更改</div>
            <div className="exit-confirm-desc">
              当前有 {dirtyCount} 篇文档尚未保存。是否在退出 Folio 前保存这些更改？
            </div>
            <div className="exit-confirm-actions">
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={() => setExitModalOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={() => void handleDiscardAndExit()}
              >
                放弃更改并退出
              </button>
              <button
                type="button"
                className="primary-pill-btn"
                onClick={() => void handleSaveAllAndExit()}
              >
                全部保存并退出
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`folio-toast ${toast.isError ? "is-error" : ""}`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};

export default App;
