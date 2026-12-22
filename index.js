/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import app from './main/app';
import { silenceIcons } from './main/utils/accessibility';

silenceIcons();

AppRegistry.registerComponent(appName, () => app);
