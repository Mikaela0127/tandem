// The language of the app after a backup was restored: Android's restart keeps the modules of the app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n, { changeLanguage, showSavedLanguage } from '../../main/storage/LanguageManager';
import { setDefaultTargetLang } from '../../main/translation/configStore';

jest.mock('react-native', () => ({
  I18nManager: { getConstants: () => ({ localeIdentifier: 'fr_FR' }) },
  Platform: { OS: 'android', select: options => options.android },
  Settings: {},
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../main/utils/tablet', () => ({ IS_IPAD: false, IS_MAC: false, IS_TABLET: false }));
jest.mock('../../main/translation/configStore', () => ({ setDefaultTargetLang: jest.fn() }));

beforeEach(() => changeLanguage('ja'));

test('that of the backup, and the Chinese of translations goes with it', async () => {
  await AsyncStorage.setItem('app_language', 'zh-Hant');
  setDefaultTargetLang.mockClear();
  await showSavedLanguage();
  expect(i18n.language).toBe('zh-Hant');
  expect(i18n.t('general_cancel')).toBe('取消');
  expect(setDefaultTargetLang.mock.calls).toEqual([['zh-Hant']]);
});

test('that of the phone where the backup has none', async () => {
  await AsyncStorage.removeItem('app_language');
  await showSavedLanguage();
  expect(i18n.language).toBe('fr');
});

test('an old backup has another name for one, and one can name a language that the app does not have', async () => {
  await AsyncStorage.setItem('app_language', 'zh-CN');
  await showSavedLanguage();
  expect(i18n.language).toBe('zh-Hans');
  await AsyncStorage.setItem('app_language', 'xx');
  await showSavedLanguage();
  expect(i18n.language).toBe('fr');
});

test('without a change nobody is told of one', async () => {
  const told = jest.fn();
  i18n.on('languageChanged', told);
  await showSavedLanguage();
  i18n.off('languageChanged', told);
  expect(i18n.language).toBe('ja');
  expect(told).not.toHaveBeenCalled();
});
