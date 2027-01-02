// The settings of the menu: what the switch for incognito mode shows is what is stored.
import React, { useState } from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import { phoneDb } from '../helpers/phoneDb';
import DisplayOptions from '../../main/components/app/DisplayOptions';
import { AppContext } from '../../main/app';
import { database } from '../../main/storage/DatabaseManager';
import { SettingsDAO } from '../../main/storage/dao/SettingsDAO';
import { useDisplaySettings } from '../../main/utils/useDisplaySettings';
import en from '../../languages/en.json';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: 'android', select: options => options.android ?? options.default },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Switch: 'Switch',
  Text: 'Text',
  View: 'View',
}));
let mockDb;
jest.mock('react-native-sqlite-storage', () => ({
  __esModule: true,
  default: { enablePromise: () => {}, openDatabase: async () => mockDb },
}));
jest.mock('react-native-fs', () => ({ exists: async () => false }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('@react-native-async-storage/async-storage', () => ({ setItem: async () => {} }));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext() }));
jest.mock('../../main/components/common/Segmented', () => 'Segmented');
jest.mock('../../main/storage/dbPath', () => ({ databasePath: name => `/db/${name}` }));

let tree;
let dao;
let write; // what becomes of the next writes, one after another: a promise to wait for
const Menu = () => <DisplayOptions {...useDisplaySettings()} currentTheme={{}} />;
const App = ({ open }) => {
  const [theme, setTheme] = useState('system');
  const [viewMode, setViewMode] = useState('full');
  const [isIncognitoMode, setIsIncognitoMode] = useState(false);
  const value = { settingsDAO: dao, theme, setTheme, viewMode, setViewMode, isIncognitoMode, setIsIncognitoMode };
  return <AppContext.Provider value={value}>{open ? <Menu /> : null}</AppContext.Provider>;
};
const shown = () => tree.root.findByType('Switch').props.value;
const tap = () => act(async () => { tree.root.findByType('Switch').props.onValueChange(); });
const stored = async () => (await dao.getSettings()).isIncognitoMode;
const later = () => {
  let end;
  const promise = new Promise((resolve, reject) => { end = { resolve, reject }; });
  return { promise, ...end };
};

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await database.close();
  mockDb = phoneDb();
  dao = new SettingsDAO(await database.open());
  write = [];
  const { executeSql } = mockDb;
  mockDb.executeSql = async (sql, params) => {
    if (sql.startsWith('UPDATE settings')) await write.shift();
    return executeSql(sql, params);
  };
  await act(async () => { tree = create(<App open />); });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

test('the switch for incognito mode is stored and shows it', async () => {
  for (const on of [true, false]) {
    await tap();
    expect(shown()).toBe(on);
    expect(await stored()).toBe(on);
  }
  expect(Alert.alert).not.toHaveBeenCalled();
});

// What is read would be noted under a switch that says "on".
test.each([['on', false], ['off', true]])('it goes back where the phone cannot store that it was switched %s, and says so', async (_name, before) => {
  if (before) await tap();
  const answer = later();
  write = [answer.promise];
  await tap();
  await act(async () => answer.reject(new Error('database or disk is full (code 13)')));
  expect(shown()).toBe(before);
  expect(await stored()).toBe(before);
  expect(Alert.alert.mock.calls).toEqual([['component_side_menu_incognito_switch', 'glossary_save_failed']]);
  expect(en.component_side_menu_incognito_switch).toBe('Incognito Mode');
  expect(en.glossary_save_failed).toBe('The change could not be saved.');
  // The next tap does it.
  await tap();
  expect(shown()).toBe(!before);
  expect(await stored()).toBe(!before);
});

test('it says so also where the menu was closed meanwhile, which shows the truth when it opens again', async () => {
  const answer = later();
  write = [answer.promise];
  await tap();
  await act(async () => tree.update(<App open={false} />));
  await act(async () => answer.reject(new Error('database is locked (code 5)')));
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  await act(async () => tree.update(<App open />));
  expect(shown()).toBe(false);
});

test.each([
  ['both are stored', [], false],
  ['the first is not', [0], false],
  ['the second is not', [1], true],
  ['neither is', [0, 1], false],
])('switched on and off again before the first is stored: %s', async (_name, failing, on) => {
  const answers = [later(), later()];
  write = answers.map(({ promise }) => promise);
  await tap();
  await tap();
  for (const [i, { resolve, reject }] of answers.entries()) {
    await act(async () => (failing.includes(i) ? reject(new Error('database is locked (code 5)')) : resolve()));
  }
  expect(shown()).toBe(on);
  expect(await stored()).toBe(on);
  expect(Alert.alert).toHaveBeenCalledTimes(failing.length);
});

test('a theme or a size of the cards that cannot be stored goes back, too', async () => {
  const [themes, sizes] = tree.root.findAllByType('Segmented');
  for (const [choice, value] of [[themes, 'dark'], [sizes, 'small']]) {
    const before = choice.props.value;
    const answer = later();
    write = [answer.promise];
    await act(async () => { choice.props.onChange(value); });
    expect(choice.props.value).toBe(value);
    await act(async () => answer.reject(new Error('database or disk is full (code 13)')));
    expect(choice.props.value).toBe(before);
  }
});
