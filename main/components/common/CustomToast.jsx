import Toast, { BaseToast, ErrorToast } from 'react-native-toast-message';
import { hairline, radius } from '../../utils/tokens';

// BaseToast brings its own radius and shadow.
const toastShape = { borderRadius: radius.inset, shadowOpacity: 0, elevation: 0 };

// TalkBack reads a toast when it appears; the live region does nothing on iOS.
const announced = { accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' };

export default function CustomToast({ currentTheme }) {
  return (
    <Toast
      position="top"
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