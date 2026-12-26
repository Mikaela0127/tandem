/* eslint-disable no-new-func -- the page's code is a source string; the test loads it as the WebView would */
/* global Buffer */
// The chosen font file: brought into the app, kept, and handed to the pages that cannot open it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import Toast from 'react-native-toast-message';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { chooseFont } from '../main/reader/fontFile';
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

// Paths and their bytes in base64.
const mockFiles = new Map();
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/app/Documents',
  CachesDirectoryPath: '/app/Library/Caches',
  exists: async path => mockFiles.has(path),
  mkdir: async () => {},
  readDir: async dir => [...mockFiles.keys()].filter(path => path.startsWith(dir)).map(path => ({ path })),
  readFile: async path => mockFiles.get(path),
  stat: async path => ({ size: String(Buffer.from(mockFiles.get(path), 'base64').length) }),
  moveFile: async (from, to) => {
    mockFiles.set(to, mockFiles.get(from));
    mockFiles.delete(from);
  },
  unlink: async path => {
    for (const file of [...mockFiles.keys()]) if (file.startsWith(path)) mockFiles.delete(file);
  },
}));

const base64 = (...bytes) => Buffer.from(bytes).toString('base64');
const TTF = base64(0, 1, 0, 0, 0, 9, 1, 2, 3, 4, 5, 6, 7);
const OTF = Buffer.from('OTTO and what follows').toString('base64');
const COPY = '/app/Library/Caches/uuid/picked-font';
const fonts = () => [...mockFiles.keys()].filter(path => path.startsWith('/app/Documents/CO3/fonts/'));

const dao = { getSettings: async () => ({}), updateSettings: jest.fn() };

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockFiles.clear();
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

  test('it is kept in the app, and the one before it goes', async () => {
    expect(await choose('My Font.v2.ttf', TTF)).toBe(true);
    const [first] = fonts();
    expect(first).toMatch(/\/\d+\.ttf$/);
    expect(mockFiles.get(first)).toBe(TTF);
    expect(getReaderSettings()).toMatchObject({ face: 'file', font: `file://${first}`, fontFamily: 'MyFontv2' });
    jest.spyOn(Date, 'now').mockReturnValue(5);
    expect(await choose('霞鹜文楷.otf', OTF)).toBe(true);
    expect([...mockFiles.keys()]).toEqual(['/app/Documents/CO3/fonts/5.otf']);
    expect(getReaderSettings().fontFamily).toBe('霞鹜文楷');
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

  test('a file that is no font is refused, with a word about it, and leaves nothing behind', async () => {
    expect(await choose('font.ttf', Buffer.from('<html>not a font').toString('base64'))).toBe(false);
    keepLocalCopy.mockResolvedValueOnce([{ status: 'error', copyError: 'no space' }]);
    expect(await choose('font.ttf')).toBe(false);
    expect(Toast.show.mock.calls).toEqual(Array(2).fill([{ type: 'error', text1: 'reader_font_import_failed' }]));
    expect(getReaderSettings()).toEqual(DEFAULTS);
    expect([...mockFiles.keys()]).toEqual([]);
  });
});

describe('on an open page', () => {
  const FILE = { ...DEFAULTS, face: 'file', font: 'file:///old-app-folder/Documents/CO3/fonts/7.ttf' };

  // A page that runs what is injected, as far as fonts go.
  function open() {
    const loaded = [];
    const document = {
      style: { textContent: '' },
      getElementById: () => document.style,
      fonts: {
        load: async () => [],
        add: font => loaded.push(font),
        delete: font => loaded.splice(loaded.indexOf(font), 1),
      },
    };
    const win = { tdmTextResized: jest.fn() };
    const FontFace = function (family, source) {
      Object.assign(this, { family, source, load: async () => this });
    };
    const injectJavaScript = jest.fn(js => new Function('window', 'document', 'FontFace', js)(win, document, FontFace));
    return { document, win, loaded, ref: { current: { injectJavaScript } } };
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
    expect(web.document.style.textContent).toContain('line-height: 1.6;');
    await show(reader, web, 1, { ...DEFAULTS, line: 2 });
    expect(web.document.style.textContent).toContain('line-height: 2;');
  });

  test('iOS: the font comes in parts, from where the app is now, and again with every page', async () => {
    const bytes = Buffer.alloc(2 * CHUNK_BYTES + 5, 7).toString('base64');
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', bytes);
    const web = open();
    const reader = await show(null, web, 1, FILE);
    expect(web.loaded).toEqual([
      expect.objectContaining({ family: 'tdm-custom-font', source: `url(data:font/ttf;base64,${bytes})` }),
    ]);
    expect(web.win.tdmTextResized).toHaveBeenCalled();
    expect(web.win).not.toHaveProperty('tdmFontParts');
    const [first] = web.loaded;
    await show(reader, web, 2, FILE);
    expect(web.loaded).toHaveLength(1);
    expect(web.loaded[0]).not.toBe(first);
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

  test('a page that goes meanwhile gets no more parts', async () => {
    mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
    const web = open();
    const read = jest.spyOn(RNFS, 'readFile').mockImplementation(() => new Promise(() => {}));
    const reader = await show(null, web, 1, FILE);
    expect(read).toHaveBeenCalled();
    await act(async () => reader.unmount());
    expect(web.loaded).toEqual([]);
  });

  test('Android opens the file itself', async () => {
    Platform.OS = 'android';
    try {
      mockFiles.set('/app/Documents/CO3/fonts/7.ttf', TTF);
      const web = open();
      await show(null, web, 1, FILE);
      expect(web.loaded).toEqual([]);
      expect(web.document.style.textContent).toContain('@font-face');
    } finally {
      Platform.OS = 'ios';
    }
  });
});
