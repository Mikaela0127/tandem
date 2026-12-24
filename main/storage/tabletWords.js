import PRESETS from '../translation/presets/providers.json';
import { noticeKey, presetNameKey } from '../translation/presetText';

// The language files speak of "this phone". On a tablet the same sentences are used with the
// words below in their place, so that the files need no second set of them.
const IPAD_WORDS = {
  en: [
    [/\b(on )this phone\b/gi, '$1this iPad'],
    [/\b(from )this phone\b/gi, '$1this iPad'],
    [/\bThis phone\b/g, 'This iPad'],
    [/\bon-phone\b/g, 'on-device'],
    [/An iPhone needs iOS 18/, 'It needs iPadOS 18'],
  ],
  fr: [[/\bsur ce téléphone\b/g, 'sur cet iPad']],
  'zh-Hans': [
    [/这部手机/g, '这台 iPad '],
    [/手机上翻译/g, '设备上翻译'],
    [/iPhone 需要 iOS 18/, '需要 iPadOS 18'],
  ],
  'zh-Hant': [
    [/這部手機/g, '這台 iPad '],
    [/手機上翻譯/g, '裝置上翻譯'],
    [/iPhone 需要 iOS 18/, '需要 iPadOS 18'],
  ],
  ja: [[/iPhoneはiOS 18/, 'iPadOS 18']],
  ko: [[/iPhone은 iOS 18/, 'iPadOS 18']],
};

// Japanese and Korean speak of a device, which a tablet is too. What is said of an iPhone
// stays: it is about Apple's own translation.
const ANDROID_WORDS = {
  en: [
    [/\bthis phone\b/g, 'this tablet'],
    [/\bThis phone\b/g, 'This tablet'],
    [/\bon-phone\b/g, 'on-device'],
  ],
  fr: [[/\bce téléphone\b/g, 'cette tablette']],
  'zh-Hans': [
    [/这部手机/g, '这台平板'],
    [/手机上翻译/g, '平板上翻译'],
  ],
  'zh-Hant': [
    [/這部手機/g, '這台平板'],
    [/手機上翻譯/g, '平板上翻譯'],
  ],
};

// Names and notices of providers are in English in providers.json, and only there.
const presetPhrases = () => {
  const phrases = {};
  PRESETS.forEach(({ id, name, notices = [] }) => {
    if (/this phone/i.test(name)) phrases[presetNameKey(id)] = name;
    notices.filter(text => /this phone/i.test(text)).forEach(text => (phrases[noticeKey(text)] = text));
  });
  return phrases;
};

export function tabletWords(code, phrases, { ipad = true } = {}) {
  const words = (ipad ? IPAD_WORDS : ANDROID_WORDS)[code];
  if (!words) return phrases;
  if (!ipad && code === 'en') phrases = { ...presetPhrases(), ...phrases };
  const result = {};
  Object.keys(phrases).forEach(key => {
    const text = words.reduce((t, [from, to]) => t.replace(from, to), phrases[key]);
    result[key] = text === phrases[key] ? text : text.replace(/iPad (?=[，。；：、]|$)/g, 'iPad');
  });
  return result;
}
