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

  test('French and English; other languages and junk have no match', () => {
    expect(languageForLocale('fr-CA')).toBe('fr');
    expect(languageForLocale('en_GB')).toBe('en');
    expect(languageForLocale('ja-JP')).toBeNull();
    expect(languageForLocale('')).toBeNull();
    expect(languageForLocale(undefined)).toBeNull();
    expect(languageForLocale(42)).toBeNull();
  });
});

describe('pickLanguage', () => {
  test('the first preferred locale with strings', () => {
    expect(pickLanguage(['ja-JP', 'zh-Hant-TW', 'en-US'])).toBe('zh-Hant');
    expect(pickLanguage(['de-DE', 'ko-KR'])).toBe('en');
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
  });
});

describe('language files', () => {
  const en = require('../languages/en.json');
  const placeholders = s => (s.match(/{{[^}]+}}/g) || []).filter((v, i, a) => a.indexOf(v) === i).sort();
  test.each(['zh-Hans', 'zh-Hant'])('%s has every English key with the same placeholders', code => {
    const strings = require(`../languages/${code}.json`);
    for (const key of Object.keys(en)) {
      expect([key, typeof strings[key]]).toEqual([key, 'string']);
      expect([key, placeholders(strings[key])]).toEqual([key, placeholders(en[key])]);
    }
  });

  test('zh-Hant uses Traditional characters and corner quotes', () => {
    const hant = Object.values(require('../languages/zh-Hant.json')).join('\n');
    for (const simplified of ['设置', '数据', '软件', '账', '“', '”']) expect(hant.includes(simplified)).toBe(false);
  });
});
