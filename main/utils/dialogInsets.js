import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const NONE = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The room a dialog keeps free for the camera, the status bar and the home indicator. On
 * Android a dialog's own window already keeps clear of them.
 */
export function useDialogInsets() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'ios' ? insets : NONE;
}
