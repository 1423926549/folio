export interface DocStats {
  words: number;
  cjkChars: number;
  latinWords: number;
  characters: number;
  lines: number;
  readingMinutes: number;
}

const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;
const LATIN_WORD_REGEX = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;

export function computeDocStats(markdown: string): DocStats {
  if (!markdown) {
    return {
      words: 0,
      cjkChars: 0,
      latinWords: 0,
      characters: 0,
      lines: 0,
      readingMinutes: 0,
    };
  }

  const lines = markdown.split(/\r?\n/).length;
  const characters = markdown.replace(/\r?\n/g, "").length;

  const cleaned = markdown
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/~~~[^\n]*\n?/g, " ");

  const cjkMatches = cleaned.match(CJK_REGEX);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const withoutCjk = cleaned.replace(CJK_REGEX, " ");
  const latinMatches = withoutCjk.match(LATIN_WORD_REGEX);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const words = cjkChars + latinWords;
  const readingMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 300));

  return {
    words,
    cjkChars,
    latinWords,
    characters,
    lines,
    readingMinutes,
  };
}
