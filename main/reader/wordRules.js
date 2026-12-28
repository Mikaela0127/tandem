// CO3's word replacer ("Y/N" to a name, and so on), applied to a chapter's HTML before
// the reader shows it. Shared with whole-work translation, which must see the same
// text as the reader or its paragraphs would hash differently and miss the cache.
//
// Rules change text only: the text between tags in the page body, never a tag, an
// attribute, the head or a <style>. The page runs JavaScript, and rules come from
// storage an imported backup replaces, so a rule must not be able to add markup or
// break out of a sanitised attribute. Each text run is decoded, the rules run on the
// plain text, and the result is escaped again.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { escapeText } from '../web/worksScreen/serializeHtml';
import { forLog } from '../web/hideFromLog';

// Elements whose content is not text to replace (kept whole), comments, and tags.
// The page comes from createCompleteHtml, whose body is serialised with < and > in
// text and attribute values escaped, so every other < starts a tag.
const TOKEN = /<(script|style|title|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->|<[^>]*>/gi;
const BODY_OPEN = /^<body\b/i;
const BODY_CLOSE = /^<\/body\b/i;

const ENTITY = /&(amp|lt|gt);/g;
const ENTITY_CHAR = { amp: '&', lt: '<', gt: '>' };

function compileRules(rules) {
  const compiled = [];
  for (const rule of rules) {
    const { match, replace, caseSensitive, useRegex } = rule ?? {};
    if (typeof match !== 'string' || !match) continue;
    try {
      const flags = caseSensitive ? 'g' : 'gi';
      const text = String(replace ?? '');
      compiled.push(
        useRegex
          ? // Regex rules keep String.replace's $1, $& and so on.
            { pattern: new RegExp(match, flags), replacement: text }
          : // A literal rule inserts its text as written: no $ expansion.
            {
              pattern: new RegExp(match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags),
              replacement: () => text,
            },
      );
    } catch {
      console.warn(`Word replacer rule ${rules.indexOf(rule) + 1} is not valid`);
    }
  }
  return compiled;
}

function replaceInText(run, compiled) {
  const plain = run.replace(ENTITY, (_, name) => ENTITY_CHAR[name]);
  let result = plain;
  for (const { pattern, replacement } of compiled) {
    result = result.replace(pattern, replacement);
  }
  // Untouched runs are kept byte for byte.
  return result === plain ? run : escapeText(result);
}

export function applyRules(html, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return html;
  const compiled = compileRules(rules);
  if (compiled.length === 0) return html;

  const source = String(html ?? '');
  const tokens = Array.from(source.matchAll(TOKEN));
  // A whole page is changed inside <body> only; a fragment without one, throughout.
  let inBody = !tokens.some(m => BODY_OPEN.test(m[0]));

  let out = '';
  let last = 0;
  const text = end => {
    const run = source.slice(last, end);
    out += inBody && run ? replaceInText(run, compiled) : run;
  };
  for (const m of tokens) {
    text(m.index);
    out += m[0];
    if (BODY_OPEN.test(m[0])) inBody = true;
    else if (BODY_CLOSE.test(m[0])) inBody = false;
    last = m.index + m[0].length;
  }
  text(source.length);
  return out;
}

export async function applyWordReplaceRules(html) {
  const rulesString = await AsyncStorage.getItem('WordReplaceRules');
  if (!rulesString) return html;
  let rules;
  try {
    rules = JSON.parse(rulesString);
  } catch (e) {
    console.warn('Failed to parse WordReplaceRules:', forLog(e));
    return html;
  }
  return applyRules(html, rules);
}
