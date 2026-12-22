import i18n from 'i18next';
import { LocaleConfig } from 'react-native-calendars';
import { dateLocale, daysAgo, formatDate, formatLongDate } from '../../main/utils/dates';
import { setCalendarLanguage } from '../../main/components/History/calendarLanguage';

jest.mock('react-native-calendars', () => ({ LocaleConfig: { locales: {}, defaultLocale: '' } }));

const day = new Date(2026, 11, 5, 9, 30);

const speak = language => {
  i18n.language = language;
};
afterEach(() => {
  jest.restoreAllMocks();
  speak(undefined);
});
const phoneIn = locale => {
  const real = Intl.DateTimeFormat;
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) =>
    args.length ? new real(...args) : { resolvedOptions: () => ({ locale }) },
  );
};

test('dates speak the language of the app', () => {
  speak('zh-Hans');
  expect(formatDate(day)).toBe('2026/12/5');
  expect(formatLongDate(day)).toBe('2026年12月5日星期六');
  speak('fr');
  expect(formatLongDate(day)).toBe('samedi 5 décembre 2026');
});

test("the phone's own way of writing dates is kept when it speaks that language", () => {
  phoneIn('en-GB');
  speak('en');
  expect(dateLocale()).toBe('en-GB');
  expect(formatDate(day)).toBe('05/12/2026');
  speak('ja');
  expect(dateLocale()).toBe('ja');
});

test('days are counted by midnights', () => {
  const now = new Date(2026, 11, 5, 9, 30).getTime();
  expect(daysAgo(new Date(2026, 11, 5, 0, 1), now)).toBe(0);
  expect(daysAgo(new Date(2026, 11, 4, 23, 0), now)).toBe(1);
  expect(daysAgo(new Date(2026, 10, 30, 23, 0), now)).toBe(5);
});

test('the calendar speaks the language of the app', () => {
  expect(setCalendarLanguage('zh-Hans', '今天')).toBe("yyyy'年'M'月'");
  expect(LocaleConfig.defaultLocale).toBe('zh-Hans');
  expect(LocaleConfig.locales['zh-Hans'].dayNamesShort[0]).toBe('周日');
  expect(LocaleConfig.locales['zh-Hans'].today).toBe('今天');
  expect(setCalendarLanguage('fr', "Aujourd'hui")).toBe('MMMM yyyy');
  expect(LocaleConfig.locales.fr.monthNames[7]).toBe('août');
});
