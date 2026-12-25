import { NativeModules } from 'react-native';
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

test('its entries are the keys that the app and the reader take', () => {
  // By the same name, or ios/CO3/MacApp.swift would never switch them on.
  const ids = entriesOf(macMenus(key => key)).map(entry => entry.id);
  expect(ids).toEqual([
    'command+,', 'command+f', 'command+control+s',
    'command+1', 'command+2', 'command+3', 'command+4', 'command+5', 'command+[',
    'command+right', 'command+left', 'command+t', 'command+shift+t',
  ]);
});

test('the menu bar is told which language its entries are in', () => {
  // macOS words its own entries in that language when the app starts again.
  const t = key => `${key} in Korean`;
  useMacMenu(t, 'ko');
  expect(NativeModules.TabletInput.setMenus).toHaveBeenCalledWith(macMenus(t), 'ko');
});
