import { EditorView, WidgetType } from "@codemirror/view";
import katex from "katex";
import mermaid from "mermaid";
import { readImageDataUrl } from "../services/workspace";
import type { ThemeMode } from "../types";

export class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = "•";
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cm-md-checkbox ${this.checked ? "is-checked" : ""}`;
    btn.setAttribute("aria-label", this.checked ? "标记为未完成" : "标记为已完成");
    btn.setAttribute("aria-pressed", String(this.checked));
    btn.innerHTML = this.checked
      ? `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M3.5 8.2 6.6 11.3 12.6 4.8"/></svg>`
      : "";

    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pos = view.posAtDOM(btn);
      const line = view.state.doc.lineAt(pos);
      const match = line.text.match(/\[([ xX])\]/);
      if (!match || match.index === undefined) return;
      const markFrom = line.from + match.index;
      view.dispatch({
        changes: {
          from: markFrom,
          to: markFrom + 3,
          insert: this.checked ? "[ ]" : "[x]",
        },
      });
    });

    return btn;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-hr";
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

export class InlineMathWidget extends WidgetType {
  constructor(readonly tex: string) {
    super();
  }

  eq(other: InlineMathWidget): boolean {
    return other.tex === this.tex;
  }

  toDOM(view: EditorView): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-math-inline";
    span.title = "点击编辑公式";
    try {
      katex.render(this.tex, span, {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      span.textContent = `$${this.tex}$`;
    }

    span.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(span);
      view.dispatch({
        selection: { anchor: Math.min(view.state.doc.length, pos + 1) },
        scrollIntoView: true,
      });
      view.focus();
    });

    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class BlockMathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly isLiveBelow: boolean
  ) {
    super();
  }

  eq(other: BlockMathWidget): boolean {
    return other.tex === this.tex && other.isLiveBelow === this.isLiveBelow;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = `cm-md-math-block ${this.isLiveBelow ? "is-live-below" : ""}`;

    if (this.isLiveBelow) {
      const badge = document.createElement("div");
      badge.className = "cm-md-preview-badge";
      badge.textContent = "公式预览";
      wrap.appendChild(badge);
    }

    const inner = document.createElement("div");
    inner.className = "cm-md-math-block-inner";
    try {
      katex.render(this.tex.trim() || "\\;", inner, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      inner.textContent = this.tex;
    }
    wrap.appendChild(inner);

    if (!this.isLiveBelow) {
      wrap.title = "点击编辑公式源码";
      wrap.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const pos = view.posAtDOM(wrap);
        const doc = view.state.doc;
        const firstLine = doc.lineAt(pos);
        const targetLineNum = Math.min(doc.lines, firstLine.number + 1);
        const targetLine = doc.line(targetLineNum);
        view.dispatch({
          selection: { anchor: targetLine.from },
          scrollIntoView: true,
        });
        view.focus();
      });
    }

    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const mermaidSvgCache = new Map<string, string>();
let lastMermaidTheme: ThemeMode | null = null;
let mermaidSeq = 0;

function ensureMermaidTheme(theme: ThemeMode): void {
  if (lastMermaidTheme === theme) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: theme === "dark" ? "dark" : "neutral",
    securityLevel: "loose",
  });
  lastMermaidTheme = theme;
}

export class MermaidWidget extends WidgetType {
  constructor(
    readonly code: string,
    readonly theme: ThemeMode,
    readonly isLiveBelow: boolean
  ) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return (
      other.code === this.code &&
      other.theme === this.theme &&
      other.isLiveBelow === this.isLiveBelow
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = `cm-md-mermaid-block ${this.isLiveBelow ? "is-live-below" : ""}`;

    const header = document.createElement("div");
    header.className = "cm-md-mermaid-header";
    const label = document.createElement("span");
    label.textContent = this.isLiveBelow ? "Mermaid 实时预览" : "Mermaid 图表";
    header.appendChild(label);

    if (!this.isLiveBelow) {
      const editHint = document.createElement("span");
      editHint.className = "cm-md-edit-hint";
      editHint.textContent = "点击编辑源码";
      header.appendChild(editHint);
    }
    wrap.appendChild(header);

    const body = document.createElement("div");
    body.className = "folio-mermaid-preview";
    wrap.appendChild(body);

    const trimmed = this.code.trim();
    const cacheKey = `${this.theme}:${trimmed}`;
    const cached = mermaidSvgCache.get(cacheKey);

    if (!trimmed) {
      body.textContent = "空白 Mermaid 图表";
    } else if (cached) {
      body.innerHTML = cached;
    } else {
      body.innerHTML = `<span class="cm-md-loading">正在渲染图表...</span>`;
      ensureMermaidTheme(this.theme);
      const id = `folio-cm-mermaid-${++mermaidSeq}`;
      mermaid
        .render(id, trimmed)
        .then(({ svg }) => {
          mermaidSvgCache.set(cacheKey, svg);
          if (mermaidSvgCache.size > 80) {
            const firstKey = mermaidSvgCache.keys().next().value;
            if (firstKey !== undefined) mermaidSvgCache.delete(firstKey);
          }
          body.innerHTML = svg;
        })
        .catch((err: unknown) => {
          document.getElementById(`d${id}`)?.remove();
          const msg =
            err instanceof Error
              ? `Mermaid 语法有误：${err.message}`
              : "Mermaid 图表渲染失败";
          body.innerHTML = "";
          const errEl = document.createElement("div");
          errEl.className = "folio-mermaid-error";
          errEl.textContent = msg;
          body.appendChild(errEl);
        });
    }

    if (!this.isLiveBelow) {
      wrap.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const pos = view.posAtDOM(wrap);
        const doc = view.state.doc;
        const firstLine = doc.lineAt(pos);
        const targetLineNum = Math.min(doc.lines, firstLine.number + 1);
        const targetLine = doc.line(targetLineNum);
        view.dispatch({
          selection: { anchor: targetLine.from },
          scrollIntoView: true,
        });
        view.focus();
      });
    }

    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class CodeFenceHeaderWidget extends WidgetType {
  constructor(
    readonly lang: string,
    readonly code: string
  ) {
    super();
  }

  eq(other: CodeFenceHeaderWidget): boolean {
    return other.lang === this.lang && other.code === this.code;
  }

  toDOM(): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "cm-md-code-header";

    const langTag = document.createElement("span");
    langTag.className = "cm-md-code-lang";
    langTag.textContent = this.lang || "code";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "cm-md-code-copy";
    copyBtn.textContent = "复制";
    copyBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.code).then(() => {
        copyBtn.textContent = "已复制";
        window.setTimeout(() => {
          copyBtn.textContent = "复制";
        }, 1400);
      });
    });

    bar.appendChild(langTag);
    bar.appendChild(copyBtn);
    return bar;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class ImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly src: string,
    readonly notePath: string | null,
    readonly workspaceRoot: string,
    readonly isLiveBelow: boolean
  ) {
    super();
  }

  eq(other: ImageWidget): boolean {
    return (
      other.alt === this.alt &&
      other.src === this.src &&
      other.notePath === this.notePath &&
      other.workspaceRoot === this.workspaceRoot &&
      other.isLiveBelow === this.isLiveBelow
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement("figure");
    figure.className = `cm-md-image-block ${this.isLiveBelow ? "is-live-below" : ""}`;

    const img = document.createElement("img");
    img.alt = this.alt || "image";
    img.loading = "lazy";

    const status = document.createElement("div");
    status.className = "cm-md-image-status";

    if (/^(https?:|data:|blob:)/i.test(this.src.trim())) {
      img.src = this.src.trim();
      figure.appendChild(img);
    } else {
      status.textContent = `加载图片中：${this.src}`;
      figure.appendChild(status);
      void readImageDataUrl(this.src, this.notePath, this.workspaceRoot)
        .then((dataUrl) => {
          status.remove();
          img.src = dataUrl;
          figure.insertBefore(img, figure.firstChild);
        })
        .catch(() => {
          status.className = "cm-md-image-status is-error";
          status.textContent = `无法加载图片：${this.src}`;
        });
    }

    img.addEventListener("error", () => {
      img.style.display = "none";
      status.className = "cm-md-image-status is-error";
      status.textContent = `图片加载失败：${this.src}`;
      if (!status.isConnected) {
        figure.appendChild(status);
      }
    });

    const cleanAlt = this.alt.trim();
    if (cleanAlt && cleanAlt.toLowerCase() !== "image") {
      const cap = document.createElement("figcaption");
      cap.textContent = cleanAlt;
      figure.appendChild(cap);
    }

    if (!this.isLiveBelow) {
      figure.title = "点击编辑图片 Markdown 源码";
      figure.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const pos = view.posAtDOM(figure);
        const line = view.state.doc.lineAt(pos);
        view.dispatch({
          selection: { anchor: line.from },
          scrollIntoView: true,
        });
        view.focus();
      });
    }

    return figure;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
