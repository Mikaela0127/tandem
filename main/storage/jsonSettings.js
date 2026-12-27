import AsyncStorage from '@react-native-async-storage/async-storage';
import { categoryName, DEFAULT_CATEGORY } from './categories';

class updateRestictionType {
  static None = 0;
  static Wifi = 1;
  // static Unmetered = 2; //Wifi and Unmetered are the same thing
  static NotRoaming = 3;
}

const DEFAULT_SETTINGS = {
  time: 1440,
  updateRestriction: [updateRestictionType.NotRoaming],
  // When a check of the library for new chapters last came to its end.
  lastCheck: null,
  compactNotifications: false,

  showChapterDate: false,

  showFullDescription: false,
  preferHtml: false,

  allowSelectingText: false,
  downloadWhileReading: 0,
  downloadOnUpdate: false,

  finishedOnboarding: false,

  addBookmarksToCategory: false,
  bookmarksCategory: DEFAULT_CATEGORY,

  showStatusBadge: false,

  // Work screen chapter list: 'newest' (last chapter on top) or 'oldest'.
  chapterOrder: 'newest',
};

// What is stored, or null where it is not the text of an object.
function objectFrom(settingsString) {
  try {
    const value = JSON.parse(settingsString);
    return typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export async function getJsonSettings() {
  try {
    const settingsString = await AsyncStorage.getItem('Settings');

    if (settingsString) {
      const parsedSettings = objectFrom(settingsString);
      // Such a value, as an edited backup can bring, has to go: nothing could be merged into it.
      if (!parsedSettings) await AsyncStorage.removeItem('Settings');
      const settings = { ...DEFAULT_SETTINGS, ...parsedSettings };
      return { ...settings, bookmarksCategory: categoryName(settings.bookmarksCategory) };
    }

    return DEFAULT_SETTINGS;
  } catch (error) {
    console.error('Error getting JSON settings:', error);
    return DEFAULT_SETTINGS;
  }
}

// Saves a few settings over the stored ones, and is the only way to write them: nothing may write
// the whole object, which is older than what another part of the app has written since. AsyncStorage
// merges them itself, so a failed read cannot reset the rest either.
export async function updateJsonSettings(patch) {
  try {
    await AsyncStorage.mergeItem('Settings', JSON.stringify(patch));
  } catch (error) {
    console.error('Error updating JSON settings:', error);
  }
}

/** The onboarding is over, the first one or a later one. Resolves to all settings as they are now. */
export async function finishOnboarding() {
  await updateJsonSettings({ finishedOnboarding: true });
  return { ...(await getJsonSettings()), finishedOnboarding: true };
}

/** A category was renamed or deleted: new bookmarks go where its works went. */
export async function moveBookmarksCategory(from, to) {
  const { bookmarksCategory } = await getJsonSettings();
  if (bookmarksCategory === from) await updateJsonSettings({ bookmarksCategory: to });
}

export const UPDATE_INTERVALS = {
  TWELVE_HOURS: { label: 'screen_preferences_selector_check_frequency_12_hours', value: 720 },
  DAILY: { label: 'screen_preferences_selector_check_frequency_daily', value: 1440 },
  EVERY_2_DAYS: { label: 'screen_preferences_selector_check_frequency_every_2_days', value: 2880 },
  EVERY_3_DAYS: { label: 'screen_preferences_selector_check_frequency_every_3_days', value: 4320 },
  WEEKLY: { label: 'screen_preferences_selector_check_frequency_weekly', value: 10080 },
  NEVER: { label: 'screen_preferences_selector_check_frequency_never', value: -1 },
};

export const UPDATE_RESTRICTIONS = {
  NONE: { label: 'screen_preferences_selector_network_restriction_none', value: updateRestictionType.None },
  WIFI: { label: 'screen_preferences_selector_network_restriction_wifi', value: updateRestictionType.Wifi },
  NOT_ROAMING: { label: 'screen_preferences_selector_network_restriction_not_roaming', value: updateRestictionType.NotRoaming },
};

export const DOWNLOAD_WHILE_READING = {
  DISABLED: { label: 'screen_preferences_selector_download_while_reading_disabled', value: 0 },
  NEXT_CHAPTER: { label: 'screen_preferences_selector_download_while_reading_next', value: 1 },
  TWO_CHAPTERS: { label: 'screen_preferences_selector_download_while_reading_next_2', value: 2 },
  THREE_CHAPTERS: { label: 'screen_preferences_selector_download_while_reading_next_3', value: 3 },
  FIVE_CHAPTERS: { label: 'screen_preferences_selector_download_while_reading_next_5', value: 5 },
  TEN_CHAPTERS: { label: 'screen_preferences_selector_download_while_reading_next_10', value: 10 },
};
