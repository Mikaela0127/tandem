import notifee, { EventType } from 'react-native-notify-kit';

// A tap can start the app, and then waits here until the library is open.
let waiting = null;
let follow = null;

const noteTap = async ({ type, detail }) => {
  if (type !== EventType.PRESS) return;
  if (follow) follow(detail.notification);
  else waiting = detail.notification;
};

/**
 * For index.js: a tap is told only once, and one that starts the app before any page is there.
 */
export const listenForTaps = () => {
  notifee.onForegroundEvent(noteTap);
  notifee.onBackgroundEvent(noteTap);
};

/** Gives `listener` the notification that is waiting and all that are tapped from now on. */
export const onNotificationTap = listener => {
  follow = listener;
  if (waiting) listener(waiting);
  waiting = null;
  return () => {
    if (follow === listener) follow = null;
  };
};
