import { tabletWords } from '../../main/storage/tabletWords';
import PRESETS from '../../main/translation/presets/providers.json';
import { presetName, presetNotice } from '../../main/translation/presetText';

const LANGUAGES = ['en', 'fr', 'ja', 'ko', 'zh-Hans', 'zh-Hant'].map(code => [
  code,
  require(`../../languages/${code}.json`),
]);

const PHONE = {
  // "phone number" stays: some providers ask for one.
  en: /\bphone\b(?! number)|iPhone needs/i,
  fr: /(?<!numéro de )téléphone\b/i,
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

describe('the words of a Mac', () => {
  const mac = (code, phrases) => tabletWords(code, phrases, { mac: true });
  // How each language tells the reader to touch the screen.
  const TOUCH = { en: /\btap/i, fr: /\b(appuyez|touche[rz])\b/i, ja: /タップ/, ko: /탭하/ };

  test.each(LANGUAGES)('%s speaks of no phone, no iPad and no touch', (code, phrases) => {
    const words = mac(code, phrases);
    expect(Object.keys(words)).toEqual(expect.arrayContaining(Object.keys(phrases)));
    const left = pattern => Object.entries(words).filter(([, text]) => pattern.test(text));
    expect(left(PHONE[code])).toEqual([]);
    expect(left(/\biOS\b|iPhone|iPad/)).toEqual([]);
    expect(TOUCH[code] ? left(TOUCH[code]) : []).toEqual([]);
    Object.keys(phrases).forEach(key => {
      expect(words[key].match(/{{\w+}}/g)).toEqual(phrases[key].match(/{{\w+}}/g));
    });
  });

  test('the providers too', () => {
    const words = mac('en', require('../../languages/en.json'));
    const t = (key, { defaultValue }) => words[key] ?? defaultValue;
    const shown = PRESETS.flatMap(preset => [presetName(preset, t), ...(preset.notices ?? []).map(text => presetNotice(text, t))]);
    expect(shown.filter(text => /this phone|iPhone|\biOS\b/i.test(text))).toEqual([]);
    expect(shown).toEqual(expect.arrayContaining([
      'On this Mac',
      'Mac: needs macOS 26 or later. Apple asks once before it downloads the language.',
    ]));
  });

  test('a sentence of each language', () => {
    const say = (code, key) => mac(code, require(`../../languages/${code}.json`))[key];
    const unsupported = 'translation_on_device_status_unsupported';
    expect(say('en', unsupported)).toBe('This Mac cannot translate on its own. It needs macOS 26 or later.');
    expect(say('zh-Hans', unsupported)).toBe('这台 Mac 无法自行翻译。需要 macOS 26 或更高版本。');
    expect(say('zh-Hant', unsupported)).toBe('這台 Mac 無法自行翻譯。需要 macOS 26 或更高版本。');
    expect(say('ja', unsupported)).toBe('この端末では端末内翻訳を利用できません。macOS 26以降が必要です。');
    expect(say('ko', unsupported)).toBe('이 기기에서는 자체 번역을 지원하지 않습니다. macOS 26 이상이 필요합니다.');
    expect(say('fr', unsupported)).toBe('Cet appareil ne peut pas traduire par lui-même. Il doit avoir macOS 26 ou une version ultérieure.');
    expect(say('fr', 'component_calendar_sub_start')).toBe('Sélectionnée : {{start}} (cliquer sur une autre date pour définir la fin)');
    expect(say('fr', 'screen_category_empty')).toBe("Aucune catégorie pour l'instant. Cliquez sur le bouton ci-dessous pour en ajouter une.");
    expect(say('zh-Hant', 'translation_settings_key_saved')).toBe('金鑰已儲存在這台 Mac 上');
  });
});
