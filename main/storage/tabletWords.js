// The language files speak of "this phone". On an iPad the same sentences are used with the
// words below in their place, so that the files need no second set of them.
const WORDS = {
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

export function tabletWords(code, phrases) {
  const words = WORDS[code];
  if (!words) return phrases;
  const result = {};
  Object.keys(phrases).forEach(key => {
    const text = words.reduce((t, [from, to]) => t.replace(from, to), phrases[key]);
    result[key] = text === phrases[key] ? text : text.replace(/iPad (?=[，。；：、]|$)/g, 'iPad');
  });
  return result;
}
