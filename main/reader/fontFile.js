// The font file that was chosen for the text. It is kept in a folder of the app: the system may
// empty the one for caches. iOS moves the app's folders with every update, so of the stored path
// only the part inside them counts there.
//
// Android's page opens the file by itself (the @font-face rule of typeCss.js). iOS lets a page open
// no file of the app, so there the app hands the font over.
/* global atob */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import Toast from 'react-native-toast-message';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick } from '@react-native-documents/picker';
import { forLog } from '../web/hideFromLog';
import { CHUNK_BYTES, partReader } from '../storage/fileChunks';
import { getReaderSettings, patchReaderSettings } from './readerSettings';
import { FILE_FONT, FONT_WAIT, handsOverFont } from './typeCss';

// Apple's systems go by names of their own for kinds of files. With none they know, an iPhone lets no
// file be chosen and a Mac every one.
const KINDS = {
  ios: ['public.truetype-ttf-font', 'public.opentype-font', 'public.truetype-collection-font'],
  android: ['font/ttf', 'font/otf', 'font/collection'],
};
// The first four letters of a file: OpenType, then TrueType, with its older mark, and collections.
const OPENTYPE = 'OTTO';
const MARKS = [OPENTYPE, '\0\x01\0\0', 'true', 'ttcf'];
// WebKit takes no address of 64 MiB or more, which is the length of such a file in base64.
const MAX_BYTES = Platform.OS === 'ios' ? 48 * 1024 * 1024 - 1 : Infinity;

const FOLDER = '/CO3/fonts/';
const folder = () => RNFS.DocumentDirectoryPath + FOLDER;
const COPY_NAME = 'picked-font';

/** What Preferences calls a font: the letters of its file's name, of every script. */
const nameOf = file =>
  file
    .replace(/\.(?=.*\.)/g, '')
    .split('.')[0]
    .replace(/[\s!-,./:-@[-^`{-~]/g, '');

/** The mark of the font file at `path`, null if a page could not use it: that says nothing about it. */
async function markOf(path) {
  const size = Number((await RNFS.stat(path)).size);
  if (size > MAX_BYTES) return null;
  const start = atob(await (await partReader(path))(4095, 0));
  const mark = start.slice(0, 4);
  if (!MARKS.includes(mark)) return null;
  // The list of its tables says where each stands. A download that was cut off does not have them all.
  const number = (at, length) => {
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + start.charCodeAt(at + i);
    return value;
  };
  const list = mark === 'ttcf' ? number(12, 4) : 0;
  const count = number(list + 4, 2);
  for (let i = 0; i < count; i++) {
    const table = list + 12 + 16 * i;
    if (!(number(table + 8, 4) + number(table + 12, 4) <= size)) return null;
  }
  return count > 0 ? mark : null;
}

async function importFont() {
  // Android has kinds for fonts from 10 on. Before, a picker that is asked for them lets no font be chosen.
  const anyFile = Platform.OS === 'android' && Platform.Version < 29;
  let file;
  try {
    [file] = await pick({ type: anyFile ? ['*/*'] : KINDS[Platform.OS] });
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return false;
    throw error;
  }
  if (!file?.name) return false;

  // The picked file may be in another app: only a copy can be read. Its name is ours, as the given
  // one could be anything.
  const [copy] = await keepLocalCopy({
    destination: 'cachesDirectory',
    files: [{ uri: file.uri, fileName: COPY_NAME }],
  });
  if (copy.status !== 'success') {
    // The part that was copied stays, up to all the room on the phone, and the picker does not say where.
    for (const { path } of await RNFS.readDir(RNFS.CachesDirectoryPath)) {
      if (await RNFS.exists(`${path}/${COPY_NAME}`)) await RNFS.unlink(path);
    }
    throw new Error(copy.copyError);
  }
  const from = decodeURIComponent(copy.localUri.replace('file://', ''));
  try {
    const mark = await markOf(from);
    if (!mark) throw new Error('Not a font file, or not all of one');
    await RNFS.mkdir(folder());
    const former = await RNFS.readDir(folder());
    // Another name each time, or a page could go on with the font it has loaded under the old one.
    const path = `${folder()}${Date.now()}.${mark === OPENTYPE ? 'otf' : 'ttf'}`;
    await RNFS.moveFile(from, path);
    const stored = await patchReaderSettings({ face: 'file', font: `file://${path}`, fontFamily: nameOf(file.name) });
    // Else the next start still goes by the former one.
    if (stored) await Promise.all(former.map(({ path: old }) => RNFS.unlink(old).catch(() => {})));
    return true;
  } finally {
    // With the folder the picker made for it.
    await RNFS.unlink(from.slice(0, from.lastIndexOf('/'))).catch(() => {});
  }
}

let running = null;

/**
 * Asks for a font file and uses it for the text. Resolves to whether it does. One at a time: a second
 * tap, while a large file is still being copied, waits for the first.
 */
export function chooseFont(t) {
  running ??= importFont()
    .catch(error => {
      console.error('Error importing a font:', forLog(error));
      Toast.show({ type: 'error', text1: t('reader_font_import_failed') });
      return false;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

function pathOf(font) {
  const path = decodeURIComponent(font.replace('file://', ''));
  const own = path.split(FOLDER)[1];
  if (own) return folder() + own;
  // Up to 0.1.7 it was put into the folder for caches.
  if (Platform.OS === 'android') return path;
  const cached = path.split('/Library/Caches/')[1];
  return cached ? `${RNFS.CachesDirectoryPath}/${cached}` : null;
}

const isThere = async font => {
  const path = pathOf(font);
  return path !== null && (await RNFS.exists(path));
};

/**
 * Uses the imported font for the text. Asks for a file where there is none, or none any more: a
 * backup holds the choice, not the file.
 */
export async function takeFont(t) {
  const { font } = getReaderSettings();
  if (font && (await isThere(font).catch(() => true))) return patchReaderSettings({ face: 'file' });
  return chooseFont(t);
}

// Ends the wait of a new page for its font (typeCss.js).
const SHOW = `(function (wait) { if (wait) wait.remove(); })(document.querySelector('head > #${FONT_WAIT}')); true;`;

async function handOver(font, inject, wanted) {
  if (!(await isThere(font))) return inject(SHOW);
  const path = pathOf(font);
  const size = Number((await RNFS.stat(path)).size);
  const read = await partReader(path);
  if (!wanted()) return;
  inject('window.tdmFontParts = []; true;');
  for (let at = 0; at < size; at += CHUNK_BYTES) {
    const part = await read(Math.min(CHUNK_BYTES, size - at), at);
    if (!wanted()) return;
    inject(`window.tdmFontParts.push('${part}'); true;`);
  }
  // An element with that name for its id would be found under it too.
  inject(`
    new FontFace('${FILE_FONT}', 'url(data:font/ttf;base64,' + window.tdmFontParts.join('') + ')').load().then(function (font) {
      var change = function () {
        if (window.tdmFont instanceof FontFace) document.fonts.delete(window.tdmFont);
        window.tdmFont = font;
        document.fonts.add(font);
        ${SHOW}
      };
      if (window.tdmChangeTextAtRest) window.tdmChangeTextAtRest(change); else change();
    }, function () { ${SHOW} });
    delete window.tdmFontParts;
    true;
  `);
}

/**
 * Hands the chosen font to the page in `webViewRef`, on iOS. `page` is another number for every
 * page that has loaded there, 0 before the first.
 */
export function useFontInPage(webViewRef, page, settings) {
  const { font } = settings;
  const used = page > 0 && handsOverFont(settings);
  useEffect(() => {
    if (!used) return undefined;
    let wanted = true;
    const inject = js => webViewRef.current?.injectJavaScript(js);
    handOver(font, inject, () => wanted).catch(error => {
      console.error('Error loading the font file:', forLog(error));
      inject(SHOW);
    });
    return () => {
      wanted = false;
    };
  }, [used, page, font, webViewRef]);
}
