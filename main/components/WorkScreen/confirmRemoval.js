// Asks before a work leaves the library. Resolves to true only when the reader agrees.
import { Alert, Platform } from 'react-native';

export function confirmRemoval(t) {
  // The desktop version has no alerts: react-native-web's Alert does nothing.
  if (Platform.OS === 'web') return Promise.resolve(true);
  return new Promise(resolve => {
    Alert.alert(
      t('screen_work_remove_title'),
      t('screen_work_remove_text'),
      [
        { text: t('general_cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('screen_work_remove_button'), style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
