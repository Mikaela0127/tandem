// Chapter names in a work's chapter list, "12. The Long Way Home", for translating them
// (translation design 11.2). No React Native import.

export interface ChapterName {
  prefix: string; // "12. ", or '' when the name has none
  title: string;
  // N for AO3's own "Chapter N", which needs no provider; null for a title someone wrote.
  numbered: string | null;
}

export function splitChapterName(name: unknown): ChapterName {
  const text = typeof name === 'string' ? name.trim() : '';
  const m = /^(\d+\.\s+)(\S[\s\S]*)$/.exec(text);
  const prefix = m ? m[1] : '';
  const title = m ? m[2] : text;
  return { prefix, title, numbered: /^chapter\s+(\d+)$/i.exec(title)?.[1] ?? null };
}

// Both target languages write it the same way.
export function numberedChapterTitle(n: string): string {
  return `第 ${n} 章`;
}

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f000}-\u{3ffff}]/u;

// A rough width in points: a wide character is one em, any other a little over half (capitals and
// medium weight counted in).
export function estimatedWidth(text: string, fontSize: number): number {
  let em = 0;
  for (const c of text) em += WIDE.test(c) ? 1 : 0.6;
  return em * fontSize;
}

// Whether a row has room for the translation with the original after it. When it does
// not, the row shows the translation alone.
export function fitsWithOriginal(
  translation: string,
  original: string,
  opts: { width: number; fontSize: number; originalFontSize: number },
): boolean {
  return (
    estimatedWidth(`${translation} `, opts.fontSize) + estimatedWidth(original, opts.originalFontSize) <= opts.width
  );
}
