// Preset names and notices in the app language. providers.json holds them in English;
// the language files hold translations under keys derived from the English text, so an
// edited notice shows its new English until it is translated again, never an old
// translation.

type T = (key: string, options: { defaultValue: string }) => string;

// FNV-1a over UTF-16 code units, 8 hex digits.
/* eslint-disable no-bitwise -- a hash is bitwise by nature */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
/* eslint-enable no-bitwise */

export function noticeKey(english: string): string {
  return `translation_notice_${hash(english)}`;
}

export function presetNameKey(presetId: string): string {
  return `translation_preset_name_${presetId.replace(/[^a-z0-9]+/gi, '_')}`;
}

export function presetNotice(english: string, t: T): string {
  return t(noticeKey(english), { defaultValue: english });
}

// Brand names have no entry and stay as they are.
export function presetName(preset: { id: string; name: string }, t: T): string {
  return t(presetNameKey(preset.id), { defaultValue: preset.name });
}
