// The calendar package speaks English unless given names and formats (XDate patterns).
import { LocaleConfig } from 'react-native-calendars';

const FORMATS = {
  'zh-Hans': { month: "yyyy'年'M'月'", day: "yyyy'年'M'月'd'日' dddd" },
  'zh-Hant': { month: "yyyy'年'M'月'", day: "yyyy'年'M'月'd'日' dddd" },
  ja: { month: "yyyy'年'M'月'", day: "yyyy'年'M'月'd'日' dddd" },
  ko: { month: "yyyy'년' M'월'", day: "yyyy'년' M'월' d'일' dddd" },
};
const DEFAULT_FORMAT = { month: 'MMMM yyyy', day: 'dddd d MMMM yyyy' };

const names = (language, count, options, date) => {
  const format = new Intl.DateTimeFormat(language, options);
  return Array.from({ length: count }, (_, i) => format.format(date(i)));
};
const month = i => new Date(2023, i, 1);
// 1 January 2023 was a Sunday.
const weekday = i => new Date(2023, 0, 1 + i);

/** Makes the calendar speak `language`. Returns the format of its month title. */
export function setCalendarLanguage(language, today) {
  const formats = FORMATS[language] ?? DEFAULT_FORMAT;
  if (LocaleConfig.defaultLocale !== language) {
    LocaleConfig.locales[language] = {
      monthNames: names(language, 12, { month: 'long' }, month),
      monthNamesShort: names(language, 12, { month: 'short' }, month),
      dayNames: names(language, 7, { weekday: 'long' }, weekday),
      dayNamesShort: names(language, 7, { weekday: 'short' }, weekday),
      today,
      formatAccessibilityLabel: formats.day,
    };
    LocaleConfig.defaultLocale = language;
  }
  return formats.month;
}
