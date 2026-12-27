// Apart from configStore.ts, so that opening the library does not load the keychain.
export const TRANSLATION_SETTINGS_KEY = 'TranslationSettings';
export const INSTALL_MARKER_KEY = 'TranslationInstallMarker';
export const COOKIE_SWEEP_KEY = 'CookieSweepPending';
export const STOPPED_CHAPTERS_KEY = 'TranslationStopped';

// AsyncStorage keys that stay with this device: a backup neither carries them nor
// replaces them (storage/Backups.js). The settings name hosts and may hold header
// values such as gateway tokens; the marker vouches for this install's keychain items; the
// third is about this device's cookies (web/account/logout.js). A restored backup must not
// make a stopped translation go on (stoppedChapters.ts).
export const DEVICE_ONLY_STORAGE_KEYS: readonly string[] = [
  TRANSLATION_SETTINGS_KEY,
  INSTALL_MARKER_KEY,
  COOKIE_SWEEP_KEY,
  STOPPED_CHAPTERS_KEY,
];
