import { Platform } from 'react-native';
import notifee from 'react-native-notify-kit';

// iOS: settles once the reader has answered whether the app may show notifications.
let asked;

/**
 * Shows a notification where the reader allows it. Never fails: what it tells of goes on without it.
 * iOS and the Mac ask the reader the first time that something begins which ends in a notification.
 */
export const notify = async notification => {
  try {
    if (Platform.OS === 'ios') {
      asked ??= notifee.requestPermission().catch(() => {});
      // Each step of it would be a banner of its own there.
      if (notification.android?.ongoing) return;
      await asked;
    }
    await notifee.displayNotification(notification);
  } catch (error) {
    console.log('[Notifications] Not shown:', error);
  }
};
