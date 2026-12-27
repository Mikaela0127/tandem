/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import app from './main/app';
import { silenceIcons } from './main/utils/accessibility';
import { listenForTaps } from './main/utils/notificationTaps';

silenceIcons();
listenForTaps();

AppRegistry.registerComponent(appName, () => app);
