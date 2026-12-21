// The language of a work in an AO3 list, for "Translate search results": works already
// in Chinese are never sent, and engines that read only English get only English works
// (tags/translator.ts TagRequest.sourceLanguage). No React Native import.

const HAN = /\p{Script=Han}/u;
const KANA_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// A BCP 47 tag from the language AO3 lists ("English", "中文-普通话 國語", "日本語", ...):
// 'en', 'zh', or 'und' for any other or unknown language. Without one, a title that is
// mostly Han with no kana or hangul counts as Chinese.
export function workLanguage(work: { language?: unknown; title?: unknown } | null | undefined): 'en' | 'zh' | 'und' {
  const shown = typeof work?.language === 'string' ? work.language.trim() : '';
  if (shown === 'English') return 'en';
  if (shown.startsWith('中文')) return 'zh';
  if (shown && shown !== 'Unknown') return 'und';
  const title = typeof work?.title === 'string' ? work.title : '';
  const chars = Array.from(title.replace(/\s+/g, ''));
  if (!chars.length || KANA_HANGUL.test(title)) return 'und';
  const han = chars.filter(c => HAN.test(c)).length;
  return han / chars.length > 0.5 ? 'zh' : 'und';
}

// Whether a translation differs from the original enough to show.
export function showsResult(original: unknown, translation: unknown): translation is string {
  return (
    typeof translation === 'string' && translation.trim() !== '' && translation.trim() !== String(original ?? '').trim()
  );
}
