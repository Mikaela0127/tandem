// The OnDeviceTranslation native module (iOS Translation framework, Android ML Kit).
//
// The only file under main/translation that imports react-native: the app passes the
// module to the registry as AdapterDeps.onDevice, so the provider layer and its tests
// run in plain Node without it.

import { NativeModules } from 'react-native';
import type { OnDeviceNative } from './types';

// null when this build or platform has no such module.
export function getOnDeviceNative(): OnDeviceNative | null {
  return (NativeModules.OnDeviceTranslation as OnDeviceNative | undefined) ?? null;
}
