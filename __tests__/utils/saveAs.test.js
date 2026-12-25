// The "save as" dialog (main/utils/saveAs.js). How a backup goes through it is in
// __tests__/screens/storage.test.js.
import RNFS from 'react-native-fs';
import { saveDocuments } from '@react-native-documents/picker';
import { saveAs } from '../../main/utils/saveAs';

jest.mock('react-native', () => ({ Platform: { OS: 'ios', isMacCatalyst: true, Version: '27.3' } }));
jest.mock('react-native-fs', () => ({ unlink: jest.fn(async () => {}), copyFile: jest.fn(async () => {}) }));
jest.mock('@react-native-documents/picker', () => ({
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: error => error instanceof Error && 'code' in error,
  saveDocuments: jest.fn(),
}));

const FILE = "/Users/reader/Caches/Ilse's map #7, 50 % 星星.epub";

beforeEach(() => jest.clearAllMocks());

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
