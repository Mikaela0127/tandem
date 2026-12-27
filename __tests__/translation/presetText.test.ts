// Preset names and notices in the app language (item 9).
import { noticeKey, presetName, presetNameKey, presetNotice } from '../../main/translation/presetText';
import { PRESETS } from '../../main/translation/providers/presets';

const fr = require('../../languages/fr.json');
const hans = require('../../languages/zh-Hans.json');
const hant = require('../../languages/zh-Hant.json');
const ja = require('../../languages/ja.json');
const ko = require('../../languages/ko.json');

test('keys are stable, short and distinct', () => {
  expect(noticeKey('abc')).toBe(noticeKey('abc'));
  expect(noticeKey('abc')).toMatch(/^translation_notice_[0-9a-f]{8}$/);
  expect(noticeKey('abc')).not.toBe(noticeKey('abd'));
  expect(presetNameKey('on-device')).toBe('translation_preset_name_on_device');
  const all = PRESETS.flatMap(p => p.notices.map(noticeKey));
  expect(new Set(all).size).toBe(all.length);
});

test.each([
  ['fr', fr],
  ['zh-Hans', hans],
  ['zh-Hant', hant],
  ['ja', ja],
  ['ko', ko],
])('every preset notice has a %s translation', (_code, strings) => {
  for (const p of PRESETS) {
    for (const n of p.notices) expect([n, typeof strings[noticeKey(n)]]).toEqual([n, 'string']);
  }
  expect(typeof strings[presetNameKey('on-device')]).toBe('string');
  expect(typeof strings[presetNameKey('custom')]).toBe('string');
});

test('falls back to the English text when there is no translation', () => {
  const t = (key: string, o: { defaultValue: string }) => (key === presetNameKey('on-device') ? '手机上翻译' : o.defaultValue);
  expect(presetName({ id: 'on-device', name: 'On this phone' }, t)).toBe('手机上翻译');
  expect(presetName({ id: 'groq', name: 'Groq' }, t)).toBe('Groq');
  expect(presetNotice('Edited notice.', t)).toBe('Edited notice.');
});
