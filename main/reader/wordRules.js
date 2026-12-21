// CO3's word replacer ("Y/N" to a name, and so on), applied to a chapter's HTML before
// the reader shows it. Shared with whole-work translation, which must see the same
// text as the reader or its paragraphs would hash differently and miss the cache.

import AsyncStorage from '@react-native-async-storage/async-storage';

export function applyRules(html, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return html;
  let result = html;
  for (const rule of rules) {
    const { match, replace, caseSensitive, useRegex } = rule ?? {};
    if (!match) continue;
    try {
      const pattern = useRegex
        ? new RegExp(match, caseSensitive ? 'g' : 'gi')
        : new RegExp(match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');
      result = result.replace(pattern, replace ?? '');
    } catch (e) {
      console.warn(`Invalid word replacer rule "${rule.title || match}":`, e);
    }
  }
  return result;
}

export async function applyWordReplaceRules(html) {
  const rulesString = await AsyncStorage.getItem('WordReplaceRules');
  if (!rulesString) return html;
  let rules;
  try {
    rules = JSON.parse(rulesString);
  } catch (e) {
    console.warn('Failed to parse WordReplaceRules:', e);
    return html;
  }
  return applyRules(html, rules);
}
