import { Linking } from 'react-native';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import { IS_MAC } from './tablet';

// The browser over the app does not come up in the Mac app, and says nothing. There a page
// opens in the reader's own browser, as from any other app on a Mac.
export default IS_MAC
  ? { isAvailable: async () => true, open: url => Linking.openURL(url) }
  : InAppBrowser;
