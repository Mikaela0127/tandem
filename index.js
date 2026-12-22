/**
 * @format
 */

import { AppRegistry, LogBox } from 'react-native';
import { name as appName } from './app.json';
import app from './main/app';

LogBox.ignoreAllLogs(); // demo screenshots only
AppRegistry.registerComponent(appName, () => app);
