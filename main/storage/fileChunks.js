// Whole files in parts. react-native-fs passes contents over the bridge as base64 text, and
// Android gives an app about 200 MB for such strings: a backup of a thousand chapters did
// not fit in one.
/* global atob, btoa */
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';

// A multiple of 3, so the base64 of a part has no padding.
export const CHUNK_BYTES = 768 * 1024;

export function bytesToBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  }
  return btoa(text);
}

// The base64 text of `length` bytes from `at` on, a multiple of CHUNK_BYTES.
export async function partReader(path, fs = RNFS) {
  // react-native-fs cannot read a part of a file on iOS (its native method declares the
  // numbers as pointers, which React Native refuses). iOS has no such limit for one string.
  if (Platform.OS === 'ios') {
    const text = await fs.readFile(path, 'base64');
    return (length, at) => text.slice((at / 3) * 4, (at / 3) * 4 + Math.ceil(length / 3) * 4);
  }
  return (length, at) => fs.read(path, length, at, 'base64');
}

export async function readBytes(path) {
  const size = Number((await RNFS.stat(path)).size);
  const bytes = new Uint8Array(size);
  if (!size) return bytes;
  const read = await partReader(path);
  let at = 0;
  while (at < size) {
    const text = atob(await read(Math.min(CHUNK_BYTES, size - at), at));
    if (!text.length) throw new Error(`Could not read all of ${path.split('/').pop()}`);
    for (let i = 0; i < text.length; i++) bytes[at + i] = text.charCodeAt(i);
    at += text.length;
  }
  return bytes;
}

// Replaces the file at `path`.
export async function writeBytes(path, bytes) {
  await RNFS.writeFile(path, bytesToBase64(bytes.subarray(0, CHUNK_BYTES)), 'base64');
  for (let at = CHUNK_BYTES; at < bytes.length; at += CHUNK_BYTES) {
    await RNFS.appendFile(path, bytesToBase64(bytes.subarray(at, at + CHUNK_BYTES)), 'base64');
  }
}
