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

/** How many midnights lie between the two moments: 0 is today, 1 yesterday. */
export function daysAgo(value, now = Date.now()) {
  const day = moment => {
    const date = new Date(moment);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.round((day(now) - day(value)) / 86400000);
}
