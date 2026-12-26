// The font file that was chosen for the text. It is kept in a folder of the app: the system may
// empty the one for caches. iOS moves the app's folders with every update, so of the stored path
// only the part inside them counts there.
//
// Android's page opens the file by itself (the @font-face rule of typeCss.js). iOS lets a page open
// no file of the app, so there the app hands the font over.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import Toast from 'react-native-toast-message';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick } from '@react-native-documents/picker';
import { CHUNK_BYTES, partReader } from '../storage/fileChunks';
import { IS_MAC } from '../utils/tablet';
import { patchReaderSettings } from './readerSettings';
import { FILE_FONT } from './typeCss';

// The Mac's panel goes by Apple's own names for kinds of files: with none it knows, every file
// could be chosen.
const KINDS = IS_MAC ? ['public.truetype-ttf-font', 'public.opentype-font'] : ['font/ttf', 'font/otf'];
// The first bytes in base64: OpenType, then TrueType with its older mark and collections.
const OPENTYPE = /^T1RUT/;
const TRUETYPE = /^(AAEAA|dHJ1Z|dHRjZ)/;

const FOLDER = '/CO3/fonts/';
const folder = () => RNFS.DocumentDirectoryPath + FOLDER;

/** What Preferences calls a font: the letters of its file's name, of every script. */
const nameOf = file =>
  file
    .replace(/\.(?=.*\.)/g, '')
    .split('.')[0]
    .replace(/[\s!-,./:-@[-^`{-~]/g, '');

async function importFont() {
  let file;
  try {
    [file] = await pick({ type: KINDS });
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return false;
    throw error;
  }
  if (!file?.name) return false;

  // The picked file may be in another app: only a copy can be read. Its name is ours, as the given
  // one could be anything.
  const [copy] = await keepLocalCopy({
    destination: 'cachesDirectory',
    files: [{ uri: file.uri, fileName: 'picked-font' }],
  });
  if (copy.status !== 'success') throw new Error(copy.copyError);
  const from = decodeURIComponent(copy.localUri.replace('file://', ''));
  try {
    const start = await (await partReader(from))(12, 0);
    if (!OPENTYPE.test(start) && !TRUETYPE.test(start)) throw new Error('Not a font file');
    await RNFS.mkdir(folder());
    const former = await RNFS.readDir(folder());
    // Another name each time, or a page could go on with the font it has loaded under the old one.
    const path = `${folder()}${Date.now()}.${OPENTYPE.test(start) ? 'otf' : 'ttf'}`;
    await RNFS.moveFile(from, path);
    const stored = await patchReaderSettings({ face: 'file', font: `file://${path}`, fontFamily: nameOf(file.name) });
    // Else the next start still goes by the former one.
    if (stored) await Promise.all(former.map(({ path: old }) => RNFS.unlink(old)));
    return true;
  } finally {
    // With the folder the picker made for it.
    await RNFS.unlink(from.slice(0, from.lastIndexOf('/'))).catch(() => {});
  }
}

/** Asks for a font file and uses it for the text. Resolves to whether it does. */
export const chooseFont = t =>
  importFont().catch(error => {
    console.error('Error importing a font:', error);
    Toast.show({ type: 'error', text1: t('reader_font_import_failed') });
    return false;
  });

function pathOf(font) {
  const path = decodeURIComponent(font.replace('file://', ''));
  const own = path.split(FOLDER)[1];
  if (own) return folder() + own;
  // Up to 0.1.7 it was put into the folder for caches.
  const cached = path.split('/Library/Caches/')[1];
  return cached ? `${RNFS.CachesDirectoryPath}/${cached}` : null;
}

async function handOver(font, inject, wanted) {
  const path = pathOf(font);
  if (!path || !(await RNFS.exists(path))) return;
  const size = Number((await RNFS.stat(path)).size);
  const read = await partReader(path);
  if (!wanted()) return;
  inject('window.tdmFontParts = []; true;');
  for (let at = 0; at < size; at += CHUNK_BYTES) {
    const part = await read(Math.min(CHUNK_BYTES, size - at), at);
    if (!wanted()) return;
    inject(`window.tdmFontParts.push('${part}'); true;`);
  }
  inject(`
    new FontFace('${FILE_FONT}', 'url(data:font/ttf;base64,' + window.tdmFontParts.join('') + ')').load().then(function (font) {
      if (window.tdmFont) document.fonts.delete(window.tdmFont);
      window.tdmFont = font;
      document.fonts.add(font);
      if (window.tdmTextResized) window.tdmTextResized();
    }, function () {});
    delete window.tdmFontParts;
    true;
  `);
}

/**
 * Hands the chosen font to the page in `webViewRef`, on iOS. `page` is another number for every
 * page that has loaded there, 0 before the first.
 */
export function useFontInPage(webViewRef, page, { face, font }) {
  const used = Platform.OS === 'ios' && page > 0 && face === 'file' && font !== '';
  useEffect(() => {
    if (!used) return undefined;
    let wanted = true;
    handOver(
      font,
      js => webViewRef.current?.injectJavaScript(js),
      () => wanted,
    ).catch(error => console.error('Error loading the font file:', error));
    return () => {
      wanted = false;
    };
  }, [used, page, font, webViewRef]);
}
