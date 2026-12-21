// Asks whether a new AO3 bookmark is public or private before it is posted: a
// public one shows on the reader's AO3 profile and the work's bookmarks page.
// Resolves to { isPrivate } or null when the reader cancels.
import { Alert, Platform } from 'react-native';
import i18n from 'i18next';

// Callers ask right after closing a menu or a Modal. iOS drops an alert shown
// while a Modal is still going away, so it waits for the close animation.
const IOS_MODAL_CLOSE_MS = 400;

export function askBookmarkVisibility({
  alert = Alert.alert,
  t = i18n.t,
  delayMs = Platform.OS === 'ios' ? IOS_MODAL_CLOSE_MS : 0,
} = {}) {
  return new Promise(resolve => {
    const ask = () =>
      alert(
        t('bookmark_visibility_title'),
        t('bookmark_visibility_body'),
        [
          {
            text: t('general_cancel'),
            style: 'cancel',
            onPress: () => resolve(null),
          },
          {
            text: t('bookmark_visibility_public'),
            onPress: () => resolve({ isPrivate: false }),
          },
          {
            text: t('bookmark_visibility_private'),
            onPress: () => resolve({ isPrivate: true }),
          },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      );
    if (delayMs > 0) setTimeout(ask, delayMs);
    else ask();
  });
}
