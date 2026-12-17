export interface FileNode {
  name: string;
  path: string;
  isDir: boolean;
  children: FileNode[] | null;
}

export interface SearchMatch {
  lineNumber: number;
  lineText: string;
  matchStart: number;
  matchEnd: number;
}

export interface SearchFileResult {
  path: string;
  name: string;
  relativePath: string;
  matches: SearchMatch[];
}

export interface FileStamp {
  mtimeMs: number;
  size: number;
}

export interface SavedImageResult {
  relativePath: string;
  absolutePath: string;
  fileName: string;
}

export interface RecentFileEntry {
  path: string;
  name: string;
  lastOpenedAt: number;
}

export interface EditorTab {
  id: string;
  title: string;
  path: string | null;
  content: string;
  savedContent: string;
  isDirty: boolean;
  fileStamp?: FileStamp | null;
  externalConflict?: boolean;
}

export interface OutlineItem {
  level: number;
  text: string;
  index: number;
  line: number;
}

export type SidebarMode = "files" | "search" | "outline";

export type ThemeMode = "light" | "dark";

export interface JumpRequest {
  index: number;
  line: number;
  nonce: number;
}
