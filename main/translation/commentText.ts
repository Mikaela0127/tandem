// A comment's text for translation (translation design 11.3). No React Native import.

import { workLanguage } from './resultLanguage';

// The most characters one part holds: within every provider's request limit and the
// translator's limit for one text.
export const COMMENT_PART_CHARS = 1400;

const BLOCKS = new Set(['p', 'div', 'blockquote', 'li', 'ul', 'ol', 'pre', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

// The text of a parsed comment, with a blank line between its paragraphs and its line
// breaks kept.
export function commentText(root: any): string {
  let out = '';
  const walk = (node: any): void => {
    for (let i = 0; i < (node?.childNodes?.length ?? 0); i++) {
      const child = node.childNodes[i];
      if (child.nodeType === 3) {
        out += String(child.nodeValue ?? '').replace(/\s+/g, ' ');
        continue;
      }
      const tag = String(child.tagName ?? '').toLowerCase();
      if (tag === 'br') {
        out += '\n';
        continue;
      }
      if (BLOCKS.has(tag)) out += '\n\n';
      walk(child);
      if (BLOCKS.has(tag)) out += '\n\n';
    }
  };
  walk(root);
  return out
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// A comment in parts of at most `max` characters, cut between paragraphs, else after a
// line, a sentence or a word. `joins[i]` goes before part i when they are put together.
export function splitComment(text: string, max = COMMENT_PART_CHARS): { parts: string[]; joins: string[] } {
  const parts: string[] = [];
  const joins: string[] = [];
  let rest = text.trim();
  let join = '';
  while (rest) {
    let end = rest.length;
    if (end > max) {
      const head = rest.slice(0, max);
      const sentence = Math.max(...['. ', '! ', '? ', '。', '！', '？'].map(s => head.lastIndexOf(s) + 1));
      const cuts = [head.lastIndexOf('\n\n'), head.lastIndexOf('\n'), sentence, head.lastIndexOf(' ')];
      // Not so early that the parts get tiny.
      end = cuts.find(c => c > max / 3) ?? max;
      // Never between the halves of an emoji.
      if (/[\ud800-\udbff]/.test(rest[end - 1])) end -= 1;
    }
    const tail = rest.slice(end);
    const part = rest.slice(0, end).trimEnd();
    parts.push(part);
    joins.push(join);
    join = rest.slice(part.length, end) + /^\s*/.exec(tail)![0];
    rest = tail.trimStart();
  }
  return { parts, joins };
}

export function joinComment(parts: readonly string[], joins: readonly string[]): string {
  return parts.map((p, i) => joins[i] + p).join('');
}

// The language of a comment, which AO3 does not say: 'zh' (nothing to translate), 'und'
// for text mostly in another script than Latin, else taken for English. Null for a
// comment with no words, such as a row of hearts.
export function commentLanguage(text: string): 'en' | 'zh' | 'und' | null {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return null;
  if (workLanguage({ title: letters.join('') }) === 'zh') return 'zh';
  const latin = letters.filter(c => /\p{Script=Latin}/u.test(c)).length;
  return latin / letters.length > 0.5 ? 'en' : 'und';
}
