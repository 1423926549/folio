import {
  type EditorState,
  type Extension,
  RangeSetBuilder,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

function findActiveParagraphRange(state: EditorState): {
  fromLine: number;
  toLine: number;
} {
  const doc = state.doc;
  const cursorLine = doc.lineAt(state.selection.main.head).number;

  // Keep fenced code block or $$ block together as one focus unit
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let fenceStartLine = -1;

  for (let ln = 1; ln <= doc.lines; ln++) {
    const text = doc.line(ln).text;
    const fenceMatch = text.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        fenceStartLine = ln;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        text.slice(fenceMatch[0].length).trim().length === 0
      ) {
        if (cursorLine >= fenceStartLine && cursorLine <= ln) {
          return { fromLine: fenceStartLine, toLine: ln };
        }
        inFence = false;
        fenceStartLine = -1;
      }
    }
  }
  if (inFence && cursorLine >= fenceStartLine) {
    return { fromLine: fenceStartLine, toLine: doc.lines };
  }

  let fromLine = cursorLine;
  while (fromLine > 1 && doc.line(fromLine - 1).text.trim().length > 0) {
    fromLine -= 1;
  }
  let toLine = cursorLine;
  while (toLine < doc.lines && doc.line(toLine + 1).text.trim().length > 0) {
    toLine += 1;
  }
  return { fromLine, toLine };
}

function buildFocusDecorations(state: EditorState): DecorationSet {
  const { fromLine, toLine } = findActiveParagraphRange(state);
  const builder = new RangeSetBuilder<Decoration>();
  const dimmedDeco = Decoration.line({ class: "cm-md-dimmed" });

  for (let ln = 1; ln <= state.doc.lines; ln++) {
    if (ln >= fromLine && ln <= toLine) continue;
    const line = state.doc.line(ln);
    builder.add(line.from, line.from, dimmedDeco);
  }
  return builder.finish();
}

export function createFocusModeExtension(): Extension {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildFocusDecorations(state);
    },
    update(prev, tr) {
      if (tr.docChanged || tr.selection !== undefined) {
        return buildFocusDecorations(tr.state);
      }
      return prev;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

export function createTypewriterExtension(
  getViewport: () => HTMLElement | null
): Extension {
  return ViewPlugin.fromClass(
    class {
      private rafId = 0;

      update(update: ViewUpdate) {
        if (!update.selectionSet && !update.docChanged) return;
        const view = update.view;
        cancelAnimationFrame(this.rafId);
        this.rafId = requestAnimationFrame(() => {
          const viewport = getViewport();
          if (!viewport) return;
          const head = view.state.selection.main.head;
          const coords = view.coordsAtPos(head);
          if (!coords) return;
          const vpRect = viewport.getBoundingClientRect();
          const targetY = vpRect.top + vpRect.height * 0.44;
          const delta = coords.top - targetY;
          if (Math.abs(delta) > 10) {
            viewport.scrollTo({
              top: Math.max(0, viewport.scrollTop + delta),
              behavior: "smooth",
            });
          }
        });
      }

      destroy() {
        cancelAnimationFrame(this.rafId);
      }
    }
  );
}
