// What a screen reader (VoiceOver, TalkBack) gets from the shared pieces of the app.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';

/** Props that keep a view and everything in it away from the screen reader. */
export const hiddenFromScreenReader = hidden =>
  hidden
    ? { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }
    : { accessibilityElementsHidden: false, importantForAccessibility: 'auto' };

/**
 * An icon is a character of an icon font, and a button without a label of its own is
 * read out with it. Icons are decoration: the button has the name. An icon that does say
 * something needs a label and `hiddenFromScreenReader(false)`.
 */
export function silenceIcons() {
  [MaterialIcons, MaterialCommunityIcons].forEach(Icon => {
    Icon.defaultProps = { ...Icon.defaultProps, ...hiddenFromScreenReader(true) };
  });
}

/** iOS has no tab role in React Native: it would say nothing at all. */
export const TAB_ROLE = Platform.OS === 'ios' ? 'button' : 'tab';

/** Moves the screen reader to a view, such as the title of what has just come up. */
export const focusScreenReader = view => {
  if (view) AccessibilityInfo.sendAccessibilityEvent(view, 'focus');
};

/** Moves the screen reader to `view`, a ref, if that is `wanted`: once it stands where it stays. */
export function useScreenReaderFocus(view, wanted = true) {
  const on = useScreenReader();
  useEffect(() => {
    if (!on || !wanted) return undefined;
    const wait = setTimeout(() => focusScreenReader(view.current), 300);
    return () => clearTimeout(wait);
  }, [on, wanted, view]);
}

/** Whether VoiceOver or TalkBack is on. */
export function useScreenReader() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let current = true;
    const change = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    AccessibilityInfo.isScreenReaderEnabled()
      .then(enabled => current && setOn(enabled))
      .catch(() => {});
    return () => {
      current = false;
      change.remove();
    };
  }, []);
  return on;
}
