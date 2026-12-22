import { AccessibilityInfo, Platform } from 'react-native';
import Toast, { BaseToast, ErrorToast } from 'react-native-toast-message';
import { hairline, radius } from '../../utils/tokens';

// BaseToast brings its own radius and shadow.
const toastShape = { borderRadius: radius.inset, shadowOpacity: 0, elevation: 0 };

// TalkBack reads a toast when it appears; the live region does nothing on iOS.
const announced = { accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' };

const announceOnIos = ({ text1, text2 }) => {
  if (Platform.OS !== 'ios') return;
  const message = [text1, text2].filter(Boolean).join('. ');
  // Queued: VoiceOver is often still speaking about the button that was tapped.
  if (message) AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
};

export default function CustomToast({ currentTheme }) {
  return (
    <Toast
      position="top"
      onShow={announceOnIos}
      bottomOffset={20}
      config={{
        success: props => (
          <BaseToast
            {...props}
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