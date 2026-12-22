import AsyncStorage from '@react-native-async-storage/async-storage';
import { containsPreset, pushJsonPreset } from '../main/storage/jsonSearches';

jest.mock('react-native', () => ({ DeviceEventEmitter: { emit: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

test('a preset saved with a space after its name is updated, not doubled', async () => {
  AsyncStorage.getItem.mockImplementation(async () => JSON.stringify({ presets: [{ name: 'Tea ', preset: 1 }, { name: 'Coffee', preset: 1 }] }));
  await expect(containsPreset('Tea')).resolves.toBe(true);
  await expect(containsPreset('')).resolves.toBe(false);
  await expect(pushJsonPreset({ name: 'Tea', preset: 2 })).resolves.toEqual([{ name: 'Tea', preset: 2 }, { name: 'Coffee', preset: 1 }]);
});
