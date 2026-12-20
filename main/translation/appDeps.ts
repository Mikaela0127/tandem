// The app's real adapter dependencies: React Native's fetch, the keychain and the
// on-device module. Kept apart so the rest of main/translation runs in Node tests.

import { readKey } from './keys';
import { getOnDeviceNative } from './providers/onDeviceNative';
import { AdapterDeps, ProviderConfig } from './providers/types';

export function baseDeps(): Omit<AdapterDeps, 'getKey'> {
  return { fetch: globalThis.fetch.bind(globalThis), onDevice: getOnDeviceNative() };
}

// getKey reads the keychain on every request and is bound to this configuration, so a
// key is only released for the endpoint it was saved for (keys.ts).
export function appAdapterDeps(config: ProviderConfig): AdapterDeps {
  return { ...baseDeps(), getKey: () => readKey(config) };
}
