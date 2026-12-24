import { tabletWords } from '../../main/storage/tabletWords';
import PRESETS from '../../main/translation/presets/providers.json';
import { presetName, presetNotice } from '../../main/translation/presetText';

const LANGUAGES = ['en', 'fr', 'ja', 'ko', 'zh-Hans', 'zh-Hant'].map(code => [
  code,
  require(`../../languages/${code}.json`),
]);

const PHONE = {
  // "phone number" stays: Azure and Baidu ask for one.
  en: /\bphone\b(?! number)|iPhone needs/i,
  fr: /téléphone\b/i,
  ja: /携帯|スマートフォン|iPhoneは/,
  ko: /휴대폰|휴대전화|스마트폰|iPhone은/,
  'zh-Hans': /手机(?!号)/,
  'zh-Hant': /手機(?!號)/,
};

describe('the words of an iPad', () => {
  test.each(LANGUAGES)('%s speaks of no phone', (code, phrases) => {
    const words = tabletWords(code, phrases);
    expect(Object.keys(words)).toEqual(Object.keys(phrases));
    const left = Object.entries(words).filter(([, text]) => PHONE[code].test(text));
    expect(left).toEqual([]);
  });

  test('placeholders and everything else stay as they are', () => {
    LANGUAGES.forEach(([code, translation]) => {
      const words = tabletWords(code, translation);
      Object.keys(translation).forEach(key => {
        expect(words[key].match(/{{\w+}}/g)).toEqual(translation[key].match(/{{\w+}}/g));
      });
    });
    expect(tabletWords('zh-Hant', { a: '譯文只儲存在這部手機上，不會發布。', b: '手機號碼' })).toEqual({
      a: '譯文只儲存在這台 iPad 上，不會發布。',
      b: '手機號碼',
    });
  });
});

describe('the words of an Android tablet', () => {
  const android = (code, phrases) => tabletWords(code, phrases, { ipad: false });

  test.each(LANGUAGES)('%s speaks of no phone, and of no iPad', (code, phrases) => {
    const words = android(code, phrases);
    expect(Object.keys(words)).toEqual(expect.arrayContaining(Object.keys(phrases)));
    // What is said of an iPhone is about Apple's translation, and stays as on an Android phone.
    const phone = { ...PHONE, en: /\bphone\b(?! number)/i, ja: /携帯|スマートフォン/, ko: /휴대폰|휴대전화|스마트폰/ }[code];
    expect(Object.entries(words).filter(([, text]) => phone.test(text))).toEqual([]);
    const changed = Object.keys(phrases).filter(key => words[key] !== phrases[key]);
    expect(changed.filter(key => /iPad/.test(words[key]))).toEqual([]);
    changed.forEach(key => expect(words[key].match(/{{\w+}}/g)).toEqual(phrases[key].match(/{{\w+}}/g)));
  });

  test('the providers too, whose English is not in the language files', () => {
    const words = android('en', require('../../languages/en.json'));
    const t = (key, { defaultValue }) => words[key] ?? defaultValue;
    const shown = PRESETS.flatMap(preset => [presetName(preset, t), ...(preset.notices ?? []).map(text => presetNotice(text, t))]);
    expect(shown.filter(text => /this phone/i.test(text))).toEqual([]);
    expect(shown).toContain('On this tablet');
  });

  test('a sentence of each language', () => {
    expect(android('en', { a: 'This phone keeps it. Kept on this phone.', b: 'on-phone translation' })).toMatchObject({
      a: 'This tablet keeps it. Kept on this tablet.',
      b: 'on-device translation',
    });
    expect(android('fr', { a: 'Enregistré sur ce téléphone' }).a).toBe('Enregistré sur cette tablette');
    expect(android('zh-Hans', { a: '译文只保存在这部手机上，不会发布。' }).a).toBe('译文只保存在这台平板上，不会发布。');
    expect(android('zh-Hant', { a: '機器翻譯和手機上翻譯只能讀英文。' }).a).toBe('機器翻譯和平板上翻譯只能讀英文。');
  });
});
