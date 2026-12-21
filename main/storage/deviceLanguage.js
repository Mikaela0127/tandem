// The app language and the default translation target from the device's preferred
// locales. Locales come as BCP 47 or ICU ids ("zh-Hant-HK", "zh_TW", "fr-CA").
// Chinese goes by script when the id has one, otherwise by region.

const TRADITIONAL_REGIONS = new Set(['tw', 'hk', 'mo']);

export function languageForLocale(locale) {
  if (typeof locale !== 'string' || !locale.trim()) return null;
  const parts = locale.trim().replace(/_/g, '-').toLowerCase().split('-');
  switch (parts[0]) {
    case 'zh':
      if (parts.includes('hant')) return 'zh-Hant';
      if (parts.includes('hans')) return 'zh-Hans';
      return parts.some(p => TRADITIONAL_REGIONS.has(p)) ? 'zh-Hant' : 'zh-Hans';
    case 'fr':
      return 'fr';
    case 'en':
      return 'en';
    case 'ja':
      return 'ja';
    case 'ko':
      return 'ko';
    default:
      return null;
  }
}

// The first preferred locale the app has strings for; English otherwise.
export function pickLanguage(locales) {
  for (const locale of Array.isArray(locales) ? locales : []) {
    const lang = languageForLocale(locale);
    if (lang) return lang;
  }
  return 'en';
}

// Translation target when the reader has not chosen one: the Chinese the app speaks,
// else the first Chinese among the device locales, else Simplified.
export function defaultTargetFor(appLanguage, locales) {
  if (appLanguage === 'zh-Hant' || appLanguage === 'zh-Hans') return appLanguage;
  for (const locale of Array.isArray(locales) ? locales : []) {
    const lang = languageForLocale(locale);
    if (lang === 'zh-Hant' || lang === 'zh-Hans') return lang;
  }
  return 'zh-Hans';
}
