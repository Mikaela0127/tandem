import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import Toast, { BaseToast, ErrorToast } from 'react-native-toast-message';
import { hairline, radius } from '../../utils/tokens';
import { IS_TABLET } from '../../utils/tablet';

// BaseToast brings its own radius, shadow and fixed height.
const toastShape = {
  borderRadius: radius.inset,
  shadowOpacity: 0,
  elevation: 0,
  height: undefined,
  minHeight: 60,
  paddingVertical: 10,
  // BaseToast is 340 wide, more than the narrowest iPad window.
  ...(IS_TABLET ? { maxWidth: '95%' } : null),
};
// A longer message is not cut after its first line.
const lines = { text1NumberOfLines: 2, text2NumberOfLines: 3 };

// TalkBack reads a toast when it appears; the live region does nothing on iOS.
const announced = { accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' };

const announceOnIos = ({ text1, text2 }) => {
  if (Platform.OS !== 'ios') return;
  const message = [text1, text2].filter(Boolean).join('. ');
  // Queued: VoiceOver is often still speaking about the button that was tapped.
  if (message) AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
};

// Below the status bar and the camera. The toast is outside the SafeAreaProvider.
const topOffset = Math.max(40, (initialWindowMetrics?.insets.top ?? 0) + 8);

// The theme of what is in front, where that has one of its own.
let ownTheme = null;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** For the reader, whose paper can be dark in the light app; null when it is left. */
export const setToastTheme = theme => {
  ownTheme = theme;
  listeners.forEach(listener => listener());
};

export default function CustomToast({ currentTheme: appTheme }) {
  const currentTheme = useSyncExternalStore(subscribe, () => ownTheme) ?? appTheme;
  return (
    <Toast
      position="top"
      topOffset={topOffset}
      onShow={announceOnIos}
      bottomOffset={20}
      config={{
        success: props => (
          <BaseToast
            {...props}
            {...lines}
            touchableContainerProps={announced}
            style={{
              backgroundColor: currentTheme.cardBackground,
              borderLeftColor: currentTheme.successColor,
              borderColor: currentTheme.borderColor,
              borderWidth: hairline,
              ...toastShape,
            }}
            text1Style={{ color: currentTheme.textColor, fontSize: 16 }}
            text2Style={{
              color: currentTheme.secondaryTextColor,
              fontSize: 14,
            }}
          />
        ),
        error: props => (
          <ErrorToast
            {...props}
            {...lines}
            touchableContainerProps={announced}
            style={{
              backgroundColor: currentTheme.cardBackground,
              borderLeftColor: currentTheme.warningTextColor,
              borderColor: currentTheme.borderColor,
              borderWidth: hairline,
              ...toastShape,
            }}
            text1Style={{ color: currentTheme.textColor, fontSize: 16 }}
            text2Style={{
              color: currentTheme.secondaryTextColor,
              fontSize: 14,
            }}
          />
        ),
      }}
    />
  );
}