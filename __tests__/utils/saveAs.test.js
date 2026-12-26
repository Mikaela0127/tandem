// The "save as" dialog (main/utils/saveAs.js). How a backup goes through it is in
// __tests__/screens/storage.test.js.
import { NativeModules } from 'react-native';
import RNFS from 'react-native-fs';
import { saveDocuments } from '@react-native-documents/picker';
import { saveAs } from '../../main/utils/saveAs';

let mockMac = false;
jest.mock('react-native', () => ({
  NativeModules: { TabletInput: { savePanel: jest.fn() } },
  Platform: { OS: 'ios', Version: '27.3' },
}));
jest.mock('../../main/utils/tablet', () => ({ get IS_MAC() { return mockMac; } }));
jest.mock('react-native-fs', () => ({ unlink: jest.fn(async () => {}), copyFile: jest.fn(async () => {}) }));
jest.mock('@react-native-documents/picker', () => ({
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: error => error instanceof Error && 'code' in error,
  saveDocuments: jest.fn(),
}));

const FILE = "/Users/reader/Caches/Ilse's map #7, 50 % 星星.epub";

beforeEach(() => {
  jest.clearAllMocks();
  mockMac = false;
});

test('a title with signs that mean something in an address still names the file', async () => {
  saveDocuments.mockResolvedValue([{ uri: 'file:///Users/reader/Desktop/map.epub', error: null }]);
  expect(await saveAs(FILE)).toBe(true);
  const { sourceUris, copy } = saveDocuments.mock.calls[0][0];
  const url = new URL(sourceUris[0]);
  expect(decodeURIComponent(url.pathname)).toBe(FILE);
  expect(url.hash + url.search).toBe('');
  expect(copy).toBe(true);
  expect(RNFS.copyFile).not.toHaveBeenCalled();
});

test.each([
  ['saved', () => saveDocuments.mockResolvedValue([{ uri: 'file:///x', error: null }]), true],
  ['closed without saving', () => saveDocuments.mockRejectedValue(Object.assign(new Error('x'), { code: 'OPERATION_CANCELED' })), false],
  ['failed', () => saveDocuments.mockResolvedValue([{ uri: 'file:///x', error: 'No space' }]), 'No space'],
])('%s: the temporary file goes', async (_, answer, result) => {
  answer();
  expect(await saveAs(FILE).catch(error => error.message)).toBe(result);
  expect(RNFS.unlink.mock.calls).toEqual([[FILE]]);
});

// The picker would never answer if the file could not be written.
test.each([
  ['saved', panel => panel.mockResolvedValue(true), true],
  ['closed without saving', panel => panel.mockResolvedValue(false), false],
  ['failed', panel => panel.mockRejectedValue(new Error('No space')), 'No space'],
])('a Mac, %s: its own panel is asked, not the picker, and the temporary file goes', async (_, answer, result) => {
  mockMac = true;
  const { savePanel } = NativeModules.TabletInput;
  answer(savePanel);
  expect(await saveAs(FILE).catch(error => error.message)).toBe(result);
  expect(savePanel.mock.calls).toEqual([[FILE]]);
  expect(saveDocuments).not.toHaveBeenCalled();
  expect(RNFS.unlink.mock.calls).toEqual([[FILE]]);
});

test('a Mac: the temporary file stays while it is copied', async () => {
  mockMac = true;
  let copied;
  NativeModules.TabletInput.savePanel.mockReturnValue(new Promise(resolve => { copied = resolve; }));
  const saving = saveAs(FILE);
  await Promise.resolve();
  expect(RNFS.unlink).not.toHaveBeenCalled();
  copied(true);
  expect(await saving).toBe(true);
});
