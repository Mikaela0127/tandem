import { Platform } from 'react-native';

/**
 * Reports `(x, y, width, height)` of a view, counted from where a panel in a Modal counts.
 *
 * On Android `measureInWindow` leaves out the status bar, but a touch does not, and beside
 * another app it is wrong by the place of the window on the screen. `measure` counts like a
 * touch, from the corner of the app.
 */
export const placeOf = (view, report) => {
  if (Platform.OS !== 'android') view.measureInWindow(report);
  else view.measure((_x, _y, width, height, pageX, pageY) => report(pageX, pageY, width, height));
};
