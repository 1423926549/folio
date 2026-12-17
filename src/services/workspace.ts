import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  MATH_DIAGRAMS_MARKDOWN,
  WELCOME_MARKDOWN,
  WRITING_GUIDE_MARKDOWN,
} from "../data/welcomeDoc";
import type {
  FileNode,
  FileStamp,
  SavedImageResult,
  SearchFileResult,
  SearchMatch,
} from "../types";

export const DEMO_WORKSPACE_ROOT = "Folio 示例笔记库";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function basenamePath(p: string): string {
  const clean = p.replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}

export function dirnamePath(p: string): string {
  const clean = p.replace(/[\\/]+$/, "");
  const lastSep = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (lastSep <= 0) {
    return "";
  }
  return clean.slice(0, lastSep);
}

export function joinPath(base: string, child: string): string {
  const sep = base.includes("\\") ? "\\" : "/";
  const cleanBase = base.replace(/[\\/]+$/, "");
  const cleanChild = child.replace(/^[\\/]+/, "");
  return cleanBase ? `${cleanBase}${sep}${cleanChild}` : cleanChild;
}

// In-memory demo filesystem for browser preview when not running inside Tauri
const demoFiles = new Map<string, string>([
  [`${DEMO_WORKSPACE_ROOT}/Welcome.md`, WELCOME_MARKDOWN],
  [`${DEMO_WORKSPACE_ROOT}/Notes/Math-and-Diagrams.md`, MATH_DIAGRAMS_MARKDOWN],
  [`${DEMO_WORKSPACE_ROOT}/Notes/Writing-Guide.md`, WRITING_GUIDE_MARKDOWN],
]);

const demoFileMtimes = new Map<string, FileStamp>([
  [`${DEMO_WORKSPACE_ROOT}/Welcome.md`, { mtimeMs: Date.now(), size: WELCOME_MARKDOWN.length }],
  [
    `${DEMO_WORKSPACE_ROOT}/Notes/Math-and-Diagrams.md`,
    { mtimeMs: Date.now(), size: MATH_DIAGRAMS_MARKDOWN.length },
  ],
  [
    `${DEMO_WORKSPACE_ROOT}/Notes/Writing-Guide.md`,
    { mtimeMs: Date.now(), size: WRITING_GUIDE_MARKDOWN.length },
  ],
]);

const demoDirs = new Set<string>([
  DEMO_WORKSPACE_ROOT,
  `${DEMO_WORKSPACE_ROOT}/Notes`,
]);

const demoImages = new Map<string, string>();
const imageDataUrlCache = new Map<string, string>();

function normalizeDemoPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

function buildDemoTree(dirPath: string): FileNode[] {
  const normalizedDir = normalizeDemoPath(dirPath);
  const prefix = `${normalizedDir}/`;
  const childDirs = new Map<string, FileNode>();
  const childFiles: FileNode[] = [];

  for (const dir of demoDirs) {
    const norm = normalizeDemoPath(dir);
    if (!norm.startsWith(prefix)) continue;
    const rest = norm.slice(prefix.length);
    if (!rest || rest.includes("/")) continue;
    childDirs.set(norm, {
      name: rest,
      path: norm,
      isDir: true,
      children: buildDemoTree(norm),
    });
  }

  for (const filePath of demoFiles.keys()) {
    const norm = normalizeDemoPath(filePath);
    if (!norm.startsWith(prefix)) continue;
    const rest = norm.slice(prefix.length);
    if (!rest || rest.includes("/")) continue;
    childFiles.push({
      name: rest,
      path: norm,
      isDir: false,
      children: null,
    });
  }

  const dirsSorted = Array.from(childDirs.values()).sort((a, b) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  );
  const filesSorted = childFiles.sort((a, b) =>
    a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  );

  return [...dirsSorted, ...filesSorted];
}

export async function pickFilesDialog(): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const selected = await open({
    directory: false,
    multiple: true,
    title: "打开 Markdown 文件",
    filters: [
      { name: "Markdown 文件", extensions: ["md", "markdown", "mdx", "txt"] },
    ],
  });
  if (Array.isArray(selected)) {
    return selected;
  }
  if (typeof selected === "string") {
    return [selected];
  }
  return [];
}

export async function getStartupFiles(): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<string[]>("get_startup_files");
}

export async function pickFolderDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return DEMO_WORKSPACE_ROOT;
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title: "选择 Markdown 笔记文件夹",
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickImageDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const selected = await open({
    directory: false,
    multiple: false,
    title: "选择要插入的图片",
    filters: [
      {
        name: "图片文件",
        extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function saveFileDialog(
  defaultPath?: string
): Promise<string | null> {
  if (!isTauriRuntime()) {
    const name = defaultPath ? basenamePath(defaultPath) : "Untitled.md";
    return `${DEMO_WORKSPACE_ROOT}/${name.endsWith(".md") ? name : `${name}.md`}`;
  }
  const selected = await save({
    defaultPath,
    title: "保存 Markdown 文件",
    filters: [{ name: "Markdown", extensions: ["md", "markdown"] }],
  });
  return selected ?? null;
}

export async function readWorkspaceTree(root: string): Promise<FileNode[]> {
  if (!isTauriRuntime()) {
    return buildDemoTree(root || DEMO_WORKSPACE_ROOT);
  }
  return invoke<FileNode[]>("read_workspace_tree", { root });
}

export async function readTextFile(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    const content = demoFiles.get(normalizeDemoPath(path));
    if (content === undefined) {
      throw new Error(`示例文件不存在: ${path}`);
    }
    return content;
  }
  return invoke<string>("read_text_file", { path });
}

export async function writeTextFile(
  path: string,
  content: string
): Promise<void> {
  if (!isTauriRuntime()) {
    const norm = normalizeDemoPath(path);
    const parent = dirnamePath(norm);
    if (parent) demoDirs.add(parent);
    demoFiles.set(norm, content);
    demoFileMtimes.set(norm, { mtimeMs: Date.now(), size: content.length });
    return;
  }
  return invoke<void>("write_text_file", { path, content });
}

export async function createFile(path: string, content = ""): Promise<void> {
  if (!isTauriRuntime()) {
    const norm = normalizeDemoPath(path);
    if (demoFiles.has(norm) || demoDirs.has(norm)) {
      throw new Error(`文件已存在: ${path}`);
    }
    const parent = dirnamePath(norm);
    if (parent) demoDirs.add(parent);
    demoFiles.set(norm, content);
    demoFileMtimes.set(norm, { mtimeMs: Date.now(), size: content.length });
    return;
  }
  return invoke<void>("create_file", { path, content });
}

export async function createDirectory(path: string): Promise<void> {
  if (!isTauriRuntime()) {
    const norm = normalizeDemoPath(path);
    if (demoDirs.has(norm) || demoFiles.has(norm)) {
      throw new Error(`目录已存在: ${path}`);
    }
    demoDirs.add(norm);
    return;
  }
  return invoke<void>("create_directory", { path });
}

export async function renameEntry(
  oldPath: string,
  newPath: string
): Promise<void> {
  if (!isTauriRuntime()) {
    const oldNorm = normalizeDemoPath(oldPath);
    const newNorm = normalizeDemoPath(newPath);
    if (demoFiles.has(oldNorm)) {
      if (demoFiles.has(newNorm)) throw new Error("目标文件名已存在");
      const content = demoFiles.get(oldNorm)!;
      demoFiles.delete(oldNorm);
      demoFiles.set(newNorm, content);
      const stamp = demoFileMtimes.get(oldNorm);
      if (stamp) {
        demoFileMtimes.delete(oldNorm);
        demoFileMtimes.set(newNorm, stamp);
      }
      return;
    }
    if (demoDirs.has(oldNorm)) {
      if (demoDirs.has(newNorm)) throw new Error("目标文件夹已存在");
      const updatedDirs = new Set<string>();
      for (const d of demoDirs) {
        if (d === oldNorm || d.startsWith(`${oldNorm}/`)) {
          updatedDirs.add(newNorm + d.slice(oldNorm.length));
        } else {
          updatedDirs.add(d);
        }
      }
      demoDirs.clear();
      updatedDirs.forEach((d) => demoDirs.add(d));

      const entries = Array.from(demoFiles.entries());
      demoFiles.clear();
      for (const [k, v] of entries) {
        if (k.startsWith(`${oldNorm}/`)) {
          demoFiles.set(newNorm + k.slice(oldNorm.length), v);
        } else {
          demoFiles.set(k, v);
        }
      }
      return;
    }
    throw new Error(`原路径不存在: ${oldPath}`);
  }
  return invoke<void>("rename_entry", { oldPath, newPath });
}

export async function deleteEntry(path: string): Promise<void> {
  if (!isTauriRuntime()) {
    const norm = normalizeDemoPath(path);
    if (demoFiles.delete(norm)) {
      demoFileMtimes.delete(norm);
      return;
    }
    if (demoDirs.has(norm)) {
      for (const d of Array.from(demoDirs)) {
        if (d === norm || d.startsWith(`${norm}/`)) demoDirs.delete(d);
      }
      for (const f of Array.from(demoFiles.keys())) {
        if (f.startsWith(`${norm}/`)) {
          demoFiles.delete(f);
          demoFileMtimes.delete(f);
        }
      }
      return;
    }
    throw new Error(`路径不存在: ${path}`);
  }
  return invoke<void>("delete_entry", { path });
}

export async function searchWorkspace(
  root: string,
  query: string,
  caseSensitive: boolean
): Promise<SearchFileResult[]> {
  if (!isTauriRuntime()) {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const normRoot = normalizeDemoPath(root || DEMO_WORKSPACE_ROOT);
    const prefix = `${normRoot}/`;
    const needle = caseSensitive ? trimmed : trimmed.toLowerCase();
    const results: SearchFileResult[] = [];

    for (const [filePath, content] of demoFiles.entries()) {
      if (!filePath.startsWith(prefix)) continue;
      const lines = content.split(/\r?\n/);
      const matches: SearchMatch[] = [];
      for (let i = 0; i < lines.length; i++) {
        const trimmedLine = lines[i].trimStart();
        const haystack = caseSensitive ? trimmedLine : trimmedLine.toLowerCase();
        const idx = haystack.indexOf(needle);
        if (idx !== -1) {
          matches.push({
            lineNumber: i + 1,
            lineText: trimmedLine,
            matchStart: idx,
            matchEnd: idx + trimmed.length,
          });
        }
      }
      if (matches.length > 0) {
        results.push({
          path: filePath,
          name: basenamePath(filePath),
          relativePath: filePath.slice(prefix.length),
          matches,
        });
      }
    }

    return results.sort((a, b) =>
      a.relativePath.toLowerCase().localeCompare(b.relativePath.toLowerCase())
    );
  }

  return invoke<SearchFileResult[]>("search_workspace", {
    root,
    query,
    caseSensitive,
  });
}

export async function getFileMtime(path: string): Promise<FileStamp | null> {
  if (!isTauriRuntime()) {
    return demoFileMtimes.get(normalizeDemoPath(path)) ?? null;
  }
  try {
    return await invoke<FileStamp>("get_file_mtime", { path });
  } catch {
    return null;
  }
}

export async function savePastedImage(
  notePath: string | null,
  workspaceRoot: string,
  filenameHint: string,
  dataBase64: string
): Promise<SavedImageResult> {
  if (!isTauriRuntime()) {
    const ext = filenameHint.split(".").pop()?.toLowerCase() || "png";
    const fileName = `img-${Date.now()}.${ext}`;
    const rel = `./assets/${fileName}`;
    const dataUrl = dataBase64.startsWith("data:")
      ? dataBase64
      : `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${dataBase64}`;
    demoImages.set(rel, dataUrl);
    imageDataUrlCache.set(`${notePath ?? ""}::${workspaceRoot}::${rel}`, dataUrl);
    return {
      relativePath: rel,
      absolutePath: `${workspaceRoot}/assets/${fileName}`,
      fileName,
    };
  }
  return invoke<SavedImageResult>("save_pasted_image", {
    notePath,
    workspaceRoot: workspaceRoot || null,
    filenameHint,
    dataBase64,
  });
}

export async function copyImageToAssets(
  sourcePath: string,
  notePath: string | null,
  workspaceRoot: string
): Promise<SavedImageResult> {
  if (!isTauriRuntime()) {
    const name = basenamePath(sourcePath) || `img-${Date.now()}.png`;
    return {
      relativePath: `./assets/${name}`,
      absolutePath: sourcePath,
      fileName: name,
    };
  }
  return invoke<SavedImageResult>("copy_image_to_assets", {
    sourcePath,
    notePath,
    workspaceRoot: workspaceRoot || null,
  });
}

export async function readImageDataUrl(
  imagePath: string,
  notePath: string | null,
  workspaceRoot: string
): Promise<string> {
  const trimmed = imagePath.trim();
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  const cacheKey = `${notePath ?? ""}::${workspaceRoot}::${trimmed}`;
  const cached = imageDataUrlCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (!isTauriRuntime()) {
    const demo = demoImages.get(trimmed);
    if (demo) return demo;
    throw new Error(`示例模式下找不到本地图片: ${trimmed}`);
  }

  const dataUrl = await invoke<string>("read_image_data_url", {
    imagePath: trimmed,
    notePath,
    workspaceRoot: workspaceRoot || null,
  });
  imageDataUrlCache.set(cacheKey, dataUrl);
  return dataUrl;
}

export function clearImageDataUrlCache(): void {
  imageDataUrlCache.clear();
}
