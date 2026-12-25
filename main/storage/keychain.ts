// react-native-keychain, and in its place on a Mac ios/CO3/MacKeychain.m. The package uses the
// data protection keychain, which on a Mac takes nothing from an app that is not signed with
// an Apple developer account (-34018). The login keychain does.
//
// Only what the app uses of the package is here, with the same results.

import { NativeModules } from 'react-native';
import * as Keychain from 'react-native-keychain';
import { IS_MAC } from '../utils/tablet';

export { ACCESS_CONTROL, ACCESSIBLE, STORAGE_TYPE } from 'react-native-keychain';

type Found = { username: string; password: string };
type MacKeychain = {
  get(service: string, reason: string): Promise<Found | null>;
  set(service: string, username: string, password: string, guarded: boolean): Promise<void>;
  remove(service: string): Promise<void>;
  services(evenAfterNo: boolean): Promise<string[]>;
};

const native: MacKeychain = NativeModules?.MacKeychain;
const STORAGE = 'keychain' as Keychain.STORAGE_TYPE;

type Package = Pick<
  typeof Keychain,
  | 'getAllGenericPasswordServices'
  | 'getGenericPassword'
  | 'hasGenericPassword'
  | 'resetGenericPassword'
  | 'setGenericPassword'
>;

const mac: Package = {
  async setGenericPassword(username, password, { service = '', accessControl } = {}) {
    // The login keychain has no Touch ID for an item: MacKeychain.m asks for it.
    await native.set(service, username, password, !!accessControl);
    return { service, storage: STORAGE };
  },
  async getGenericPassword({ service = '', authenticationPrompt } = {}) {
    // macOS goes on with it in its own sentence: "Tandem" is trying to unlock your saved login.
    const reason = authenticationPrompt?.title ?? '';
    const found = await native.get(service, reason.charAt(0).toLowerCase() + reason.slice(1));
    return found ? { ...found, service, storage: STORAGE } : false;
  },
  async resetGenericPassword({ service = '' } = {}) {
    await native.remove(service);
    return true;
  },
  async hasGenericPassword({ service = '' } = {}) {
    return (await native.services(false)).includes(service);
  },
  // The app lists them once when it starts, and again before it saves a key if that failed.
  getAllGenericPasswordServices: () => native.services(true),
};

export const {
  getAllGenericPasswordServices,
  getGenericPassword,
  hasGenericPassword,
  resetGenericPassword,
  setGenericPassword,
} = IS_MAC ? mac : (Keychain as Package);
