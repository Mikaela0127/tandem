/* eslint-disable no-new-func -- the page's code is a source string; the test loads it as the WebView would */
/* global Buffer */
// The chosen font file: brought into the app, kept, and handed to the pages that cannot open it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import Toast from 'react-native-toast-message';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { chooseFont, takeFont } from '../main/reader/fontFile';
import { DEFAULTS, getReaderSettings, loadReaderSettings, patchReaderSettings } from '../main/reader/readerSettings';
import { usePageType } from '../main/reader/usePageType';
import { CHUNK_BYTES } from '../main/storage/fileChunks';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Dimensions: { get: () => ({ width: 402, height: 874 }) },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, mergeItem: async () => {} }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('@react-native-documents/picker', () => ({
  errorCodes: { OPERATION_CANCELED: 'cancelled' },
  isErrorWithCode: error => 'code' in error,
  keepLocalCopy: jest.fn(async ({ files }) => [
    { status: 'success', localUri: `file:///app/Library/Caches/uuid/${files[0].fileName}` },
  ]),
  pick: jest.fn(),
}));

// Paths and their bytes in base64, and the folders that have been made for them.
const mockFiles = new Map();
const mockFolders = new Set();
const mockIn = path => {
  if (!mockFolders.has(path.slice(0, path.lastIndexOf('/') + 1))) throw new Error(`no such folder: ${path}`);
};
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/app/Documents',
  CachesDirectoryPath: '/app/Library/Caches',
  exists: async path => mockFiles.has(path),
  mkdir: async dir => void mockFolders.add(dir),
  // What stands in the folder itself: files, and folders with a file in them.
  readDir: async dir => {
    const inside = dir.replace(/\/?$/, '/');
    mockIn(inside);
    const names = [...mockFiles.keys()].filter(path => path.startsWith(inside)).map(path => path.slice(inside.length).split('/')[0]);
    return [...new Set(names)].map(name => ({ path: inside + name }));
  },
  readFile: async path => mockFiles.get(path),
  stat: async path => ({ size: String(Buffer.from(mockFiles.get(path), 'base64').length) }),
  moveFile: async (from, to) => {
    mockIn(to);
    mockFiles.set(to, mockFiles.get(from));
    mockFiles.delete(from);
  },
  read: async (path, length, at) =>
    Buffer.from(mockFiles.get(path), 'base64').subarray(at, at + length).toString('base64'),
  unlink: jest.fn(async path => {
    for (const file of [...mockFiles.keys()]) if (`${file}/`.startsWith(`${path}/`)) mockFiles.delete(file);
  }),
}));

// A font file with as many tables as most have, of 8 bytes each, `cut` bytes short. `before` is what
// a collection has first.
const TABLES = 20;
function fontFile(mark, { before = '', cut = 0 } = {}) {
  const at = Buffer.byteLength(before, 'latin1');
  const list = Buffer.alloc(12 + TABLES * 16 + TABLES * 8);
  list.write(mark, 'latin1');
  list.writeUInt16BE(TABLES, 4);
  for (let i = 0; i < TABLES; i++) {
    list.writeUInt32BE(at + 12 + 16 * TABLES + 8 * i, 12 + 16 * i + 8);
    list.writeUInt32BE(8, 12 + 16 * i + 12);
  }
  const all = Buffer.concat([Buffer.from(before, 'latin1'), list]);
  return all.subarray(0, all.length - cut).toString('base64');
}
const TTF = fontFile('\0\x01\0\0');
const OTF = fontFile('OTTO');
const COPY = '/app/Library/Caches/uuid/picked-font';
const fonts = () => [...mockFiles.keys()].filter(path => path.startsWith('/app/Documents/CO3/fonts/'));

const dao = { getSettings: async () => ({}), updateSettings: jest.fn() };

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockFiles.clear();
  mockFolders.clear();
  mockFolders.add('/app/Library/Caches/');
  await loadReaderSettings(dao);
  await patchReaderSettings(DEFAULTS);
});
afterEach(() => jest.restoreAllMocks());

describe('choosing one', () => {
  const choose = (name, bytes) => {
    pick.mockResolvedValueOnce([{ uri: 'content://files/1', name }]);
    if (bytes) mockFiles.set(COPY, bytes);
    return chooseFont(key => key);
  };

  test('it is kept in the app, and the one before it goes; other files in the caches stay', async () => {
    mockFiles.set('/app/Library/Caches/other', 'x');
    expect(await choose('My Font.v2.ttf', TTF)).toBe(true);
    const [first] = fonts();
    expect(first).toMatch(/\/\d+\.ttf$/);
    expect(mockFiles.get(first)).toBe(TTF);
    expect(getReaderSettings()).toMatchObject({ face: 'file', font: `file://${first}`, fontFamily: 'MyFontv2' });
    jest.spyOn(Date, 'now').mockReturnValue(5);
    expect(await choose('霞鹜文楷.otf', OTF)).toBe(true);
    expect([...mockFiles.keys()]).toEqual(['/app/Library/Caches/other', '/app/Documents/CO3/fonts/5.otf']);
    expect(getReaderSettings().fontFamily).toBe('霞鹜文楷');
  });

  test('one before it that cannot be deleted does not stand in its way', async () => {
    await choose('One.ttf', TTF);
    jest.spyOn(Date, 'now').mockReturnValue(5);
    RNFS.unlink.mockRejectedValueOnce(new Error('busy'));
    expect(await choose('Two.ttf', TTF)).toBe(true);
    expect(getReaderSettings().fontFamily).toBe('Two');
    expect(Toast.show).not.toHaveBeenCalled();
  });

  test('a second tap meanwhile waits for the first', async () => {
    const both = [choose('One.ttf', TTF), chooseFont(key => key)];
    expect(await Promise.all(both)).toEqual([true, true]);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  test('each system is asked for fonts by the names it knows', async () => {
    await choose('One.ttf', TTF);
    Platform.OS = 'android';
    try {
      await choose('Two.ttf', TTF);
    } finally {
      Platform.OS = 'ios';
    }
    expect(pick.mock.calls.map(([{ type }]) => type)).toEqual([
      ['public.truetype-ttf-font', 'public.opentype-font', 'public.truetype-collection-font'],
      ['font/ttf', 'font/otf', 'font/collection'],
    ]);
  });

  test('the one before it stays where the choice could not be stored: the next start needs it', async () => {
    await choose('One.ttf', TTF);
    const [first] = fonts();
    jest.spyOn(Date, 'now').mockReturnValue(5);
    dao.updateSettings.mockRejectedValueOnce(new Error('database or disk is full'));
    await choose('Two.ttf', TTF);
    expect(fonts()).toEqual([first, '/app/Documents/CO3/fonts/5.ttf']);
  });

  test('the name it comes with makes no path', async () => {
    await choose('../../library.ttf', TTF);
    expect(keepLocalCopy.mock.calls[0][0].files).toEqual([{ uri: 'content://files/1', fileName: 'picked-font' }]);
    expect(fonts()).toHaveLength(1);
  });

  test('none is chosen: nothing changes, and nothing is said', async () => {
    pick.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'cancelled' }));
    expect(await chooseFont(key => key)).toBe(false);
    expect(getReaderSettings()).toEqual(DEFAULTS);
    expect(Toast.show).not.toHaveBeenCalled();
  });

  test('older marks and collections are fonts too', async () => {
    expect(await choose('Old.ttf', fontFile('true'))).toBe(true);
    const before = 'ttcf\0\x01\0\0\0\0\0\x01\0\0\0\x10';
    expect(await choose('Two in one.ttf', fontFile('\0\x01\0\0', { before }))).toBe(true);
    expect(await choose('Two in one.ttf', fontFile('\0\x01\0\0', { before, cut: 1 }))).toBe(false);
  });

  test('one that a page would not take is refused while the former is still there: cut off, or too large', async () => {
    await choose('One.ttf', TTF);
    const before = getReaderSettings();
    for (const cut of [1, 170, 400]) expect(await choose('Two.ttf', fontFile('\0\x01\0\0', { cut }))).toBe(false);
    jest.spyOn(RNFS, 'stat').mockResolvedValueOnce({ size: String(48 * 1024 * 1024) });
    expect(await choose('Two.ttf', TTF)).toBe(false);
    expect(Toast.show).toHaveBeenCalledTimes(4);
    expect(getReaderSettings()).toEqual(before);
    expect(fonts()).toHaveLength(1);
  });

  test('a file that is no font is refused, with a word about it, and leaves nothing behind', async () => {
    expect(await choose('font.ttf', Buffer.from('<html>not a font').toString('base64'))).toBe(false);
    // For the web only: no page takes it as a file of the kinds above.
    expect(await choose('font.ttf', fontFile('wOFF'))).toBe(false);
    keepLocalCopy.mockResolvedValueOnce([{ status: 'error', copyError: 'no space' }]);
    expect(await choose('font.ttf')).toBe(false);
    pick.mockRejectedValueOnce(new Error('no app to choose a file with'));
    expect(await chooseFont(key => key)).toBe(false);
    expect(Toast.show.mock.calls).toEqual(Array(4).fill([{ type: 'error', text1: 'reader_font_import_failed' }]));
    expect(getReaderSettings()).toEqual(DEFAULTS);
    expect([...mockFiles.keys()]).toEqual([]);
  });

  describe('on Android before 10, which knows no kind of file for fonts', () => {
    beforeEach(() => Object.assign(Platform, { OS: 'android', Version: 28 }));
    afterEach(() => Object.assign(Platform, { OS: 'ios', Version: undefined }));

    test.each([
      [24, ['*/*']],
      [28, ['*/*']],
      [29, ['font/ttf', 'font/otf', 'font/collection']],
    ])('every file can be chosen, and from 10 on fonts only (%s)', async (version, type) => {
      Platform.Version = version;
      expect(await choose('One.ttf', TTF)).toBe(true);
      expect(pick.mock.calls).toEqual([[{ type }]]);
    });

    test('one that is no font is refused with a word about it, and its copy goes', async () => {
      await choose('One.ttf', TTF);
      const before = [getReaderSettings(), [...mockFiles.keys()]];
      expect(await choose('fonts.zip', Buffer.from('PK\x03\x04').toString('base64'))).toBe(false);
      expect(Toast.show).toHaveBeenCalledTimes(1);
      expect([getReaderSettings(), [...mockFiles.keys()]]).toEqual(before);
    });

    test('of one too large for the phone nothing stays either', async () => {
      const others = ['/app/Library/Caches/other', '/app/Library/Caches/uuid-2/restore.zip'];
      others.forEach(path => mockFiles.set(path, 'x'));
      keepLocalCopy.mockImplementationOnce(async () => {
        mockFiles.set(COPY, 'as much of it as there was room for');
        return [{ status: 'error', copyError: 'No space left on device' }];
      });
      expect(await choose('Film.mp4')).toBe(false);
      expect(Toast.show).toHaveBeenCalledTimes(1);
      expect([...mockFiles.keys()]).toEqual(others);
    });
  });
});

describe('taking the imported one', () => {
  const HERE = '/app/Documents/CO3/fonts/7.ttf';
  const take = async (font, files = [HERE]) => {
    files.forEach(path => mockFiles.set(path, TTF));
    await patchReaderSettings({ font });
    pick.mockRejectedValue(Object.assign(new Error('x'), { code: 'cancelled' }));
    await takeFont(key => key);
    return [getReaderSettings().face, pick.mock.calls.length];
  };

  test('needs no file while it is there, wherever the app’s folders have moved', async () => {
    expect(await take('file:///old-app-folder/Documents/CO3/fonts/7.ttf')).toEqual(['file', 0]);
  });

  test('asks for one where there is none, or none any more: a backup does not hold it', async () => {
    expect(await take('')).toEqual(['system', 1]);
    expect(await take('file:///old-app-folder/Documents/CO3/fonts/6.ttf')).toEqual(['system', 2]);
    expect(await take('file:///elsewhere.ttf')).toEqual(['system', 3]);
  });

  test('takes the word of the settings where it cannot look', async () => {
    jest.spyOn(RNFS, 'exists').mockRejectedValueOnce(new Error('busy'));
    expect(await take(`file://${HERE}`)).toEqual(['file', 0]);
  });

  test('finds what Android has in its folder for caches', async () => {
    Platform.OS = 'android';
    try {
      const old = '/data/user/0/app/cache/uuid/My Font.ttf';
      expect(await take('file:///data/user/0/app/cache/uuid/My%20Font.ttf', [old])).toEqual(['file', 0]);
    } finally {
      Platform.OS = 'ios';
    }
  });
});

describe('on an open page', () => {
  const FILE = { ...DEFAULTS, face: 'file', font: 'file:///old-app-folder/Documents/CO3/fonts/7.ttf' };

  // A page that runs what is injected, as far as fonts go.
  function open() {
    const loaded = [];
    // The page of a chapter shows no text before its font has come.
    const wait = { remove: jest.fn() };
    const styles = { 'tdm-type-font': { textContent: '' }, 'tdm-type': { textContent: '' } };
    const document = {
      getElementById: id => styles[id],
      querySelector: which => (which === 'head > #tdm-font-wait' ? wait : null),
      fonts: {
        load: async () => [],
        add: font => loaded.push(font),
        delete: font => loaded.splice(loaded.indexOf(font), 1),
      },
    };
    const win = { tdmChangeText: change => change(), tdmTextResized() {}, tdmChangeTextAtRest: jest.fn(change => change()) };
    const FontFace = function (family, source) {
      const load = async () => {
        if (source.includes('ZGFtYWdlZA==')) throw new Error('no font');
        return this;
      };
      Object.assign(this, { family, source, load });
    };
    const injectJavaScript = jest.fn(js => new Function('window', 'document', 'FontFace', js)(win, document, FontFace));
    return { win, loaded, shown: () => wait.remove.mock.calls.length > 0, css: id => styles[id].textContent, ref: { current: { injectJavaScript } } };
  }
  const Reader = ({ webView, page, settings }) => usePageType(webView, page, settings, 1) && null;
  const show = async (renderer, web, page, settings) => {
    const element = <Reader webView={web.ref} page={page} settings={settings} />;
    let made = renderer;
    await act(async () => {
      if (made) made.update(element);
      else made = create(element);
    });
    return made;
  };

  test('the page follows the settings; before it has loaded nothing is sent', async () => {
    const web = open();
    const reader = await show(null, web, 0, DEFAULTS);
    expect(web.ref.current.injectJavaScript).not.toHaveBeenCalled();
    await show(reader, web, 1, DEFAULTS);
    expect(web.css('tdm-type')).toContain('line-height: 1.6;');
    await show(reader, web, 1, { ...DEFAULTS, line: 2 });
    expect(web.css('tdm-type')).toContain('line-height: 2;');
  });

  test('iOS: the font comes in parts, from where the app is now, and again with every page', async () => {
    const bytes = Buffer.alloc(2 * CHUNK_BYTES + 5, 7).toString('base64');
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', bytes);
    const web = open();
    const reader = await show(null, web, 1, FILE);
    expect(web.loaded).toEqual([
      expect.objectContaining({ family: 'tdm-custom-font', source: `url(data:font/ttf;base64,${bytes})` }),
    ]);
    expect(web.win).not.toHaveProperty('tdmFontParts');
    const [first] = web.loaded;
    await show(reader, web, 2, FILE);
    expect(web.loaded).toHaveLength(1);
    expect(web.loaded[0]).not.toBe(first);
  });

  test('iOS: another file takes the place of the first on the same page', async () => {
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
    mockFiles.set('/app/Documents/CO3/fonts/8.otf', OTF);
    const web = open();
    const reader = await show(null, web, 1, FILE);
    await show(reader, web, 1, { ...FILE, font: 'file:///app/Documents/CO3/fonts/8.otf' });
    expect(web.loaded.map(({ source }) => source)).toEqual([`url(data:font/ttf;base64,${OTF})`]);
  });

  test('iOS: a font that comes while the reader moves the text waits for the page to rest', async () => {
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
    const web = open();
    let change;
    web.win.tdmChangeTextAtRest = given => {
      change = given;
    };
    // The page has an element of the work's with this id.
    web.win.tdmFont = { tagName: 'P' };
    await show(null, web, 1, FILE);
    expect([web.loaded, web.shown()]).toEqual([[], false]);
    change();
    expect(web.loaded).toHaveLength(1);
    expect(web.shown()).toBe(true);
  });

  test('iOS: the text does not wait for a font that is missing, damaged or cannot be read', async () => {
    const missing = open();
    await show(null, missing, 1, FILE);
    expect(missing.shown()).toBe(true);
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', 'ZGFtYWdlZA==');
    const damaged = open();
    await show(null, damaged, 1, FILE);
    expect([damaged.loaded, damaged.shown()]).toEqual([[], true]);
    jest.spyOn(RNFS, 'stat').mockRejectedValueOnce(new Error('busy'));
    const busy = open();
    await show(null, busy, 1, FILE);
    expect([busy.loaded, busy.shown()]).toEqual([[], true]);
  });

  test('iOS: a page without a place to keep, as in Preferences', async () => {
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
    const web = open();
    delete web.win.tdmChangeTextAtRest;
    await show(null, web, 1, FILE);
    expect(web.loaded).toHaveLength(1);
  });

  test('iOS: a font of an earlier version is found in the folder for caches; a missing one is left out', async () => {
    mockFiles.set('/app/Library/Caches/uuid/My Font.ttf', TTF);
    const web = open();
    const reader = await show(null, web, 1, { ...FILE, font: 'file:///old/Library/Caches/uuid/My%20Font.ttf' });
    expect(web.loaded).toHaveLength(1);
    await show(reader, web, 1, { ...FILE, font: 'file:///old/Library/Caches/uuid/gone.ttf' });
    await show(reader, web, 1, { ...FILE, font: 'file:///elsewhere.ttf' });
    expect(web.loaded).toHaveLength(1);
    expect(console.error).not.toHaveBeenCalledWith('Error loading the font file:', expect.anything());
  });

  test('a page that goes meanwhile gets no parts', async () => {
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
    for (const leave of [reader => reader.unmount(), reader => reader.update(<Reader webView={{}} page={0} settings={FILE} />)]) {
      const web = open();
      let answer;
      jest.spyOn(RNFS, 'readFile').mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
      const reader = await show(null, web, 1, FILE);
      await act(async () => {
        leave(reader);
      });
      await act(async () => answer(TTF));
      expect(web.ref.current.injectJavaScript.mock.calls.filter(([js]) => js.includes('tdmFontParts'))).toEqual([]);
    }
  });

  test('Android opens the file itself', async () => {
    Platform.OS = 'android';
    try {
      mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
      const web = open();
      await show(null, web, 1, FILE);
      expect(web.css('tdm-type-font')).toContain('@font-face');
      expect(web.ref.current.injectJavaScript).toHaveBeenCalledTimes(1);
    } finally {
      Platform.OS = 'ios';
    }
  });
});
