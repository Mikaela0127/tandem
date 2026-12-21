import { defaultTargetFor, languageForLocale, pickLanguage } from '../main/storage/deviceLanguage';

describe('languageForLocale', () => {
  test('Chinese by script, then by region', () => {
    expect(languageForLocale('zh-Hant-TW')).toBe('zh-Hant');
    expect(languageForLocale('zh-Hant')).toBe('zh-Hant');
    expect(languageForLocale('zh_TW')).toBe('zh-Hant');
    expect(languageForLocale('zh-HK')).toBe('zh-Hant');
    expect(languageForLocale('zh-MO')).toBe('zh-Hant');
    expect(languageForLocale('zh-Hans-HK')).toBe('zh-Hans'); // script wins over region
    expect(languageForLocale('zh-CN')).toBe('zh-Hans');
    expect(languageForLocale('zh_SG')).toBe('zh-Hans');
    expect(languageForLocale('zh')).toBe('zh-Hans');
  });

  test('French, English, Japanese and Korean; other languages and junk have no match', () => {
    expect(languageForLocale('fr-CA')).toBe('fr');
    expect(languageForLocale('en_GB')).toBe('en');
    expect(languageForLocale('ja-JP')).toBe('ja');
    expect(languageForLocale('ja_JP')).toBe('ja');
    expect(languageForLocale('ko-KR')).toBe('ko');
    expect(languageForLocale('ko-Kore-KR')).toBe('ko');
    expect(languageForLocale('de-DE')).toBeNull();
    expect(languageForLocale('')).toBeNull();
    expect(languageForLocale(undefined)).toBeNull();
    expect(languageForLocale(42)).toBeNull();
  });
});

describe('pickLanguage', () => {
  test('the first preferred locale with strings', () => {
    expect(pickLanguage(['ja-JP', 'zh-Hant-TW', 'en-US'])).toBe('ja');
    expect(pickLanguage(['de-DE', 'ko-KR'])).toBe('ko');
    expect(pickLanguage(['de-DE', 'zh-Hant-TW', 'ja-JP'])).toBe('zh-Hant');
    expect(pickLanguage(['de-DE', 'it-IT'])).toBe('en');
    expect(pickLanguage([])).toBe('en');
    expect(pickLanguage(null)).toBe('en');
  });
});

describe('defaultTargetFor', () => {
  test('follows a Chinese app language, else the device, else Simplified', () => {
    expect(defaultTargetFor('zh-Hant', ['zh-CN'])).toBe('zh-Hant');
    expect(defaultTargetFor('zh-Hans', ['zh-TW'])).toBe('zh-Hans');
    expect(defaultTargetFor('en', ['en-US', 'zh-HK'])).toBe('zh-Hant');
    expect(defaultTargetFor('fr', ['fr-FR'])).toBe('zh-Hans');
    expect(defaultTargetFor('ja', ['ja-JP'])).toBe('zh-Hans');
    expect(defaultTargetFor('ko', ['ko-KR', 'zh-TW'])).toBe('zh-Hant');
  });
});

describe('language files', () => {
  const en = require('../languages/en.json');
  const placeholders = s => (s.match(/{{[^}]+}}/g) || []).filter((v, i, a) => a.indexOf(v) === i).sort();
  test.each(['zh-Hans', 'zh-Hant', 'ja', 'ko'])('%s has every English key with the same placeholders', code => {
    const strings = require(`../languages/${code}.json`);
    for (const key of Object.keys(en)) {
      expect([key, typeof strings[key]]).toEqual([key, 'string']);
      expect([key, placeholders(strings[key])]).toEqual([key, placeholders(en[key])]);
    }
  });

  test.each(['ja', 'ko'])('%s has the same keys as zh-Hans, the provider notices included', code => {
    const strings = require(`../languages/${code}.json`);
    const hans = require('../languages/zh-Hans.json');
    expect(Object.keys(strings).sort()).toEqual(Object.keys(hans).sort());
    for (const key of Object.keys(hans)) {
      expect([key, placeholders(strings[key])]).toEqual([key, placeholders(hans[key])]);
    }
  });

  test('every language with a flag has its image', () => {
    jest.isolateModules(() => {
      const { getFlagImage } = require('../main/utils/FlagUtils');
      for (const code of ['GB', 'FR', 'CN', 'TW', 'JP', 'KR']) expect([code, getFlagImage(code)]).not.toEqual([code, null]);
      expect(getFlagImage('XX')).toBeNull();
    });
  });

  test('zh-Hant uses Traditional characters and corner quotes', () => {
    const hant = Object.values(require('../languages/zh-Hant.json')).join('\n');
    for (const simplified of ['设置', '数据', '软件', '账', '“', '”']) expect(hant.includes(simplified)).toBe(false);
  });
});
