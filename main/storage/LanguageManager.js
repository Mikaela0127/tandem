import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { I18nManager, Platform, Settings } from 'react-native';
import en from '../../languages/en.json';
import fr from '../../languages/fr.json';
import zhHans from '../../languages/zh-Hans.json';
import zhHant from '../../languages/zh-Hant.json';
import ja from '../../languages/ja.json';
import ko from '../../languages/ko.json';
import { setDefaultTargetLang } from '../translation/configStore';
import { IS_IPAD, IS_MAC, IS_TABLET } from '../utils/tablet';
import { defaultTargetFor, pickLanguage } from './deviceLanguage';
import { tabletWords } from './tabletWords';

export const availableLanguages = [
  {
    code: 'en',
    label: 'English',
    flag: 'GB',
    translation: en,
  },
  {
    code: 'fr',
    label: 'Français',
    flag: 'FR',
    translation: fr,
  },
  // Simplified Chinese shows China's flag and Traditional Chinese Taiwan's, as images:
  // some systems leave out the Taiwan flag emoji.
  {
    code: 'zh-Hans',
    label: '简体中文',
    flag: 'CN',
    translation: zhHans,
  },
  {
    code: 'zh-Hant',
    label: '繁體中文',
    flag: 'TW',
    translation: zhHant,
  },
  {
    code: 'ja',
    label: '日本語',
    flag: 'JP',
    translation: ja,
  },
  {
    code: 'ko',
    label: '한국어',
    flag: 'KR',
    translation: ko,
  },
];

// Codes saved by earlier versions.
const RENAMED = { 'zh-CN': 'zh-Hans' };

// The device's preferred locales, most preferred first. iOS lists the reader's
// languages; Android gives the current locale.
export function deviceLocales() {
  const locales = [];
  try {
    if (Platform.OS === 'ios') {
      const apple = Settings.get('AppleLanguages');
      if (Array.isArray(apple)) locales.push(...apple);
    }
  } catch {
    // Not available: fall through.
  }
  try {
    const id = I18nManager.getConstants?.().localeIdentifier;
    if (id) locales.push(id);
  } catch {
    // Not available: fall through.
  }
  try {
    locales.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    // Not available: English.
  }
  return locales;
}

const DEVICE_LOCALES = deviceLocales();
const DEVICE_LANGUAGE = pickLanguage(DEVICE_LOCALES);

const resources = {};
availableLanguages.forEach(lang => {
  resources[lang.code] = {
    translation: IS_TABLET
      ? tabletWords(lang.code, lang.translation, { ipad: IS_IPAD, mac: IS_MAC })
      : lang.translation,
  };
});

// The reader's choice; before they choose, the device's language.
export const getSavedLanguage = async () => {
  try {
    const savedLang = await AsyncStorage.getItem('app_language');
    if (savedLang && RENAMED[savedLang]) {
      await AsyncStorage.setItem('app_language', RENAMED[savedLang]);
      return RENAMED[savedLang];
    }
    if (savedLang && resources[savedLang]) return savedLang;
  } catch (e) {
    // Unreadable: use the device's language.
  }
  return DEVICE_LANGUAGE;
};

// A reader who has not chosen a translation target gets the Chinese of the app.
i18n.on('languageChanged', lng => setDefaultTargetLang(defaultTargetFor(lng, DEVICE_LOCALES)));

i18n.use(initReactI18next).init({
  resources,
  lng: DEVICE_LANGUAGE,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

// Also after a restore, whose backup can bring another one: Android's restart keeps this module.
export const showSavedLanguage = async () => {
  const savedLang = await getSavedLanguage();
  if (savedLang !== i18n.language) await i18n.changeLanguage(savedLang);
};
showSavedLanguage();

export const changeLanguage = async lng => {
  await AsyncStorage.setItem('app_language', lng);
  await i18n.changeLanguage(lng);
};

export default i18n;
