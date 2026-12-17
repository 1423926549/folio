import type { OutlineItem } from "../types";

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, "$1")
    .trim();
}

export function extractOutline(markdown: string): OutlineItem[] {
  const lines = markdown.split(/\r?\n/);
  const items: OutlineItem[] = [];

  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);

    if (fenceMatch) {
      const marker = fenceMatch[1];
      const char = marker[0];
      if (!inFence) {
        inFence = true;
        fenceChar = char;
        fenceLen = marker.length;
      } else if (char === fenceChar && marker.length >= fenceLen) {
        const trailing = line.slice(fenceMatch[0].length).trim();
        if (trailing.length === 0) {
          inFence = false;
          fenceChar = "";
          fenceLen = 0;
        }
      }
      continue;
    }

    if (inFence) {
      continue;
    }

    const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*$/);
    if (!headingMatch) {
      continue;
    }

    const level = headingMatch[1].length;
    const rawText = headingMatch[2].replace(/\s+#+\s*$/, "");
    const cleanText = stripInlineMarkdown(rawText) || rawText.trim();

    items.push({
      level,
      text: cleanText,
      index: items.length,
      line: i + 1,
    });
  }

  return items;
}
