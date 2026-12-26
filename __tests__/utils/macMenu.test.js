import { readFileSync } from 'fs';
import { NativeModules } from 'react-native';
import { PLACES } from '../../main/components/app/places';
import { idOf } from '../../main/utils/keyCommands';
import { macMenus, useMacMenu } from '../../main/utils/macMenu';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios', isPad: true, isMacCatalyst: true },
  NativeModules: { TabletInput: { setMenus: jest.fn() } },
  NativeEventEmitter: class {},
}));
jest.mock('react', () => ({ ...jest.requireActual('react'), useEffect: run => run() }));

const LANGUAGES = ['en', 'fr', 'zh-Hans', 'zh-Hant', 'ja', 'ko'];
const entriesOf = menus => menus.flatMap(menu => menu.groups.flat());

test.each(LANGUAGES)('%s: every menu and entry has a name', language => {
  const words = require(`../../languages/${language}.json`);
  const english = require('../../languages/en.json');
  // As i18next: French has English for what is about translation.
  const menus = macMenus(key => words[key] ?? english[key] ?? key);
  const named = [...menus.filter(menu => 'title' in menu), ...entriesOf(menus)];
  expect(named.length).toBeGreaterThan(12);
  for (const { title } of named) expect(title).not.toMatch(/^$|_/);
});

test('no key stands in the menu twice, and each needs Command', () => {
  const entries = entriesOf(macMenus(key => key));
  expect(new Set(entries.map(entry => entry.id)).size).toBe(entries.length);
  for (const entry of entries) expect(entry).toMatchObject({ command: true, id: expect.stringMatching(/^command\+/) });
});

test('its entries are keys that the app or the reader takes, and names', () => {
  // By the same id and with a title, or ios/CO3/MacApp.swift would never switch them on.
  const key = /input: (?:'([^']+)'|String\(index \+ 1\)),((?:\s*(?:command|control|shift): true,)*)\s*title: /g;
  const taken = ['app.jsx', 'screens/chapterReader.jsx', 'screens/translation/useChapterTranslation.jsx']
    .flatMap(file => [...readFileSync(`${__dirname}/../../main/${file}`, 'utf8').matchAll(key)])
    .flatMap(([, input, flags]) => {
      const has = Object.fromEntries((flags.match(/\w+(?=:)/g) ?? []).map(flag => [flag, true]));
      return (input ? [input] : PLACES.map((_, index) => String(index + 1))).map(one => idOf({ input: one, ...has }));
    });
  const ids = entriesOf(macMenus(name => name)).map(entry => entry.id);
  expect(ids.filter(id => !taken.includes(id))).toEqual([]);
});

test('the menu bar is told which language its entries are in', () => {
  // macOS words its own entries in that language when the app starts again.
  const t = key => `${key} in Korean`;
  useMacMenu(t, 'ko');
  expect(NativeModules.TabletInput.setMenus).toHaveBeenCalledWith(macMenus(t), 'ko');
});
