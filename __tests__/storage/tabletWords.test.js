import { tabletWords } from '../../main/storage/tabletWords';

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
