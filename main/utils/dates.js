// Dates and times in the app's language. The phone's own locale is kept when it speaks
// that language (a British phone keeps day/month/year in English).
import i18n from 'i18next';
import { languageForLocale } from '../storage/deviceLanguage';

export function dateLocale(language = i18n.language) {
  const phone = Intl.DateTimeFormat().resolvedOptions().locale;
  return !language || languageForLocale(phone) === language ? phone : language;
}

export const formatDate = value => new Date(value).toLocaleDateString(dateLocale());

export const formatLongDate = value =>
  new Date(value).toLocaleDateString(dateLocale(), {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

export const formatTime = value =>
  new Date(value).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The day in AO3's lists ("22 Dec 2026") as midnight UTC, as the ISO dates of its work
 * pages parse. Date itself would read this form as midnight in the phone's time zone.
 */
export function parseListDate(text) {
  const [, day, month, year] = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(text?.trim() ?? '') ?? [];
  const index = MONTHS.indexOf(month);
  return index < 0 ? null : Date.UTC(Number(year), index, Number(day));
}

/**
 * The date of a work or chapter. AO3 gives a day without a time, stored as midnight UTC,
 * so the phone's time zone must not move it. Any other value is a real moment (saved when
 * AO3 gave no date) or the local midnight that older versions stored from lists.
 */
export function formatAO3Date(value) {
  const date = new Date(value);
  return formatDate(
    date.getTime() % 86400000 === 0
      ? new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12)
      : date,
  );
}

/** The day of a moment in the phone's time zone, written as the calendar does (2026-12-22). */
export function dayKey(value) {
  const date = new Date(value);
  const two = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The first and last moment, in the phone's time zone, of the days between two day keys. */
export function dayBounds(start, end) {
  const midnight = (key, daysLater) => {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day + daysLater).getTime();
  };
  // Not 23:59 of the last day: where clocks go back at midnight, that hour comes twice.
  return [midnight(start, 0), midnight(end || start, 1) - 1];
}

/** How many midnights lie between the two moments: 0 is today, 1 yesterday. */
export function daysAgo(value, now = Date.now()) {
  const day = moment => {
    const date = new Date(moment);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.round((day(now) - day(value)) / 86400000);
}
