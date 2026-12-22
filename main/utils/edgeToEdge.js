import { Platform } from 'react-native';

// From Android 15 the app is drawn under the system bars. A Modal is a window of its own
// that stops at the bars, unless it is given statusBarTranslucent and navigationBarTranslucent.
export const EDGE_TO_EDGE = Platform.OS === 'android' && Platform.Version >= 35;
