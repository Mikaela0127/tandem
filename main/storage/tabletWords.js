import PRESETS from '../translation/presets/providers.json';
import { noticeKey, presetNameKey } from '../translation/presetText';

// The language files speak of "this phone". On a tablet or a Mac the same sentences are used with
// the words below in their place, so that the files need no second set of them.
const IPAD_WORDS = {
  en: [
    [/\b(on )this phone\b/gi, '$1this iPad'],
    [/\b(from )this phone\b/gi, '$1this iPad'],
    [/\bThis phone\b/g, 'This iPad'],
    [/\bon-phone\b/g, 'on-device'],
    [/An iPhone needs iOS 18/, 'It needs iPadOS 18'],
  ],
  fr: [
    [/\bsur ce téléphone\b/g, 'sur cet iPad'],
    [/Un iPhone doit avoir iOS 18/, 'Il doit avoir iPadOS 18'],
  ],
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

// A Mac is clicked, not tapped. Japanese and Korean speak of a device here too.
const MAC_WORDS = {
  en: [
    [/\bthis phone\b/g, 'this Mac'],
    [/\bThis phone\b/g, 'This Mac'],
    [/\bon-phone\b/g, 'on-device'],
    [/An iPhone needs iOS 18 or later; the iOS Simulator is not supported/, 'It needs macOS 26 or later'],
    [/iPhone: needs iOS 18/, 'Mac: needs macOS 26'],
    [/\biOS 26\.4/, 'macOS 26.4'],
    [/\btap\b/g, 'click'],
    [/\bTap\b/g, 'Click'],
  ],
  fr: [
    [/\bce téléphone\b/g, 'ce Mac'],
    [/Un iPhone doit avoir iOS 18 ou une version ultérieure ; le simulateur iOS n'est pas pris en charge/, 'Il doit avoir macOS 26 ou une version ultérieure'],
    [/iPhone : il faut iOS 18/, 'Mac : il faut macOS 26'],
    [/\biOS 26\.4/, 'macOS 26.4'],
    [/\bappuyez sur\b/g, 'cliquez sur'],
    [/\bAppuyez sur\b/g, 'Cliquez sur'],
    [/\bTouchez pour\b/g, 'Cliquez pour'],
    [/\bTouchez\b/g, 'Cliquez sur'],
    [/\btoucher\b/g, 'cliquer sur'],
    [/\bToucher\b/g, 'Cliquer sur'],
  ],
  'zh-Hans': [
    [/这部手机/g, '这台 Mac '],
    [/手机上翻译/g, '设备上翻译'],
    [/iPhone 需要 iOS 18 或更高版本；不支持 iOS 模拟器/, '需要 macOS 26 或更高版本'],
    [/iPhone：需要 iOS 18/, 'Mac：需要 macOS 26'],
    [/iOS 26\.4/, 'macOS 26.4'],
  ],
  'zh-Hant': [
    [/這部手機/g, '這台 Mac '],
    [/手機上翻譯/g, '裝置上翻譯'],
    [/iPhone 需要 iOS 18 或更高版本；不支援 iOS 模擬器/, '需要 macOS 26 或更高版本'],
    [/iPhone：需要 iOS 18/, 'Mac：需要 macOS 26'],
    [/iOS 26\.4/, 'macOS 26.4'],
  ],
  ja: [
    [/iPhoneはiOS 18以降が必要で、iOSシミュレータには非対応です/, 'macOS 26以降が必要です'],
    [/iPhone：iOS 18/, 'Mac：macOS 26'],
    [/iOS 26\.4/, 'macOS 26.4'],
    [/タップ/g, 'クリック'],
  ],
  ko: [
    [/iPhone은 iOS 18 이상이 필요하며, iOS 시뮬레이터는 지원되지 않습니다/, 'macOS 26 이상이 필요합니다'],
    [/iPhone: iOS 18/, 'Mac: macOS 26'],
    [/iOS 26\.4/, 'macOS 26.4'],
    [/탭하/g, '클릭하'],
  ],
};

const reword = (text, words) => words.reduce((t, [from, to]) => t.replace(from, to), text);

// Names and notices of providers are in English in providers.json, and only there.
const presetPhrases = words => {
  const phrases = {};
  const add = (key, text) => {
    if (reword(text, words) !== text) phrases[key] = text;
  };
  PRESETS.forEach(({ id, name, notices = [] }) => {
    add(presetNameKey(id), name);
    notices.forEach(text => add(noticeKey(text), text));
  });
  return phrases;
};

export function tabletWords(code, phrases, { ipad = true, mac = false } = {}) {
  const words = (mac ? MAC_WORDS : ipad ? IPAD_WORDS : ANDROID_WORDS)[code];
  if (!words) return phrases;
  if ((mac || !ipad) && code === 'en') phrases = { ...presetPhrases(words), ...phrases };
  const result = {};
  Object.keys(phrases).forEach(key => {
    const text = reword(phrases[key], words);
    result[key] = text === phrases[key] ? text : text.replace(/(iPad|Mac) (?=[，。；：、]|$)/g, '$1');
  });
  return result;
}
