/* eslint-env node */
// Bytes are exact at every size around a part, also when a read gives less than asked.
const mockFile = { bytes: null, most: Infinity };
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('react-native-fs', () => ({
  stat: async () => ({ size: mockFile.bytes.length }),
  read: async (_, length, at) =>
    mockFile.bytes.subarray(at, at + Math.min(length, mockFile.most)).toString('base64'),
  readFile: async () => mockFile.bytes.toString('base64'),
  writeFile: async (_, text) => {
    mockFile.bytes = Buffer.from(text, 'base64');
  },
  appendFile: async (_, text) => {
    mockFile.bytes = Buffer.concat([mockFile.bytes, Buffer.from(text, 'base64')]);
  },
}));

import { Platform } from 'react-native';
import { CHUNK_BYTES, readBytes, writeBytes } from '../main/storage/fileChunks';

const sizes = [0, 1, 2, 3, 4, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, CHUNK_BYTES * 2, CHUNK_BYTES * 2 + 2];

test.each(['android', 'ios'])('%s', async os => {
  Platform.OS = os;
  for (const size of sizes) {
    const bytes = Buffer.alloc(size);
    for (let i = 0; i < size; i++) bytes[i] = (i * 31) % 256;
    await writeBytes('/x', new Uint8Array(bytes));
    expect(mockFile.bytes.equals(bytes)).toBe(true);
    expect(Buffer.from(await readBytes('/x')).equals(bytes)).toBe(true);
  }
});

test('short reads', async () => {
  Platform.OS = 'android';
  mockFile.bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 256));
  mockFile.most = 1001;
  expect(Buffer.from(await readBytes('/x')).equals(mockFile.bytes)).toBe(true);
});
