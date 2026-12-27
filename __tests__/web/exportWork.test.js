/* eslint-env node */
// "Download as EPUB/...": AO3's own link, paced as interactive AO3 requests, never
// retried, one export at a time, written to a temp file, copied beside the
// destination and swapped in by rename.
jest.mock('react-native-fs', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('../../main/web/requestManager', () => jest.fn());
import { Platform } from 'react-native';
import { createPacer, RateLimitedError } from '../../main/web/ao3Pace';
import {
  downloadLinks,
  exportFileName,
  exportWork,
  forgetDownloadLinks,
  rememberDownloadLinks,
} from '../../main/web/download/exportWork';

const MENU = `<li class="download"><button>Download</button><ul class="expandable secondary">
  <li><a href="/downloads/123/Old_and_Gray.azw3?updated_at=1700000000">AZW3</a></li>
  <li><a href="/downloads/123/Old_and_Gray.epub?updated_at=1700000000">EPUB</a></li>
  <li><a href="/downloads/999/Other.pdf?updated_at=1">PDF</a></li>
  <li><a href="/downloads/123/Old_and_Gray.html?updated_at=1700000000&amp;x=1">HTML</a></li>
</ul></li>`;
const PAGE = `<html><body>${MENU}<div class="userstuff"><a href="/downloads/123/Planted.mobi">x</a></div></body></html>`;

// A file system of names mapped to contents. react-native-fs writes the file and
// calls `begin` only for a 2xx answer. `failMove(from, to)` makes a move fail after
// writing half of the destination (a copy across folders).
function fakeFs(answers, existing = {}, { failMove = () => false } = {}) {
  const files = new Map(Object.entries(existing));
  const calls = [];
  const moves = [];
  return {
    calls,
    moves,
    files,
    fs: {
      DownloadDirectoryPath: '/dl',
      CachesDirectoryPath: '/cache',
      downloadFile: opts => {
        calls.push(opts);
        const a = answers.shift();
        const ok = a.status >= 200 && a.status < 300;
        if (ok) opts.begin?.({ statusCode: a.status, headers: { 'Content-Type': a.type ?? 'application/epub+zip' } });
        if (ok || a.partial) files.set(opts.toFile, a.body ?? 'new');
        const bytesWritten = ok ? (a.body ?? 'new').length : 0;
        return {
          promise: a.fail ? Promise.reject(a.fail) : Promise.resolve({ statusCode: a.status, bytesWritten }),
        };
      },
      // On iOS React Native refuses this call at once, before there is a promise.
      read: (p, length, at, encoding) => {
        if (Platform.OS === 'ios') throw new Error('Objective C type NSInteger is unsupported.');
        return Promise.resolve(Buffer.from(files.get(p) ?? '').subarray(at, at + length).toString(encoding));
      },
      readFile: async (p, encoding) => Buffer.from(files.get(p) ?? '').toString(encoding),
      exists: async p => files.has(p),
      unlink: async p => {
        files.delete(p);
      },
      moveFile: async (from, to) => {
        moves.push([from, to]);
        if (failMove(from, to)) {
          files.set(to, 'half');
          throw new Error('copy failed');
        }
        files.set(to, files.get(from));
        files.delete(from);
      },
    },
  };
}

const contents = f => Object.fromEntries(f.files);

beforeEach(() => {
  Platform.OS = 'android';
  Platform.Version = 36;
  forgetDownloadLinks();
});

test("AO3's links are read from its download menu, for this work only", () => {
  expect(downloadLinks(PAGE, 123)).toEqual({
    azw3: '/downloads/123/Old_and_Gray.azw3?updated_at=1700000000',
    epub: '/downloads/123/Old_and_Gray.epub?updated_at=1700000000',
    html: '/downloads/123/Old_and_Gray.html?updated_at=1700000000&x=1',
  });
  expect(downloadLinks('<p>no links</p>', 123)).toEqual({});
  // Without the menu the whole page is read; backslashes and spaces never match.
  expect(downloadLinks('<a href="/downloads/123/a\\..\\b.pdf">', 123)).toEqual({});
  expect(downloadLinks('<a href="/downloads/123/Fine.pdf">', 123)).toEqual({ pdf: '/downloads/123/Fine.pdf' });
});

test('a remembered link is used without loading the page; the file lands under title and number', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }]);
  const fetchPage = jest.fn();
  await expect(
    exportWork(123, 'epub', 'A/B: C?', { fs: f.fs, pacer: createPacer(), fetchPage, now: () => 5 }),
  ).resolves.toEqual({ filename: 'A_B_ C_ (123).epub', path: '/dl/A_B_ C_ (123).epub' });
  expect(fetchPage).not.toHaveBeenCalled();
  expect(f.calls[0].fromUrl).toBe('https://archiveofourown.org/downloads/123/Old_and_Gray.epub?updated_at=1700000000');
  expect(f.calls[0].toFile).toMatch(/^\/cache\/export-123-5-\d+\.epub$/);
  expect(f.calls[0].headers['User-Agent']).toMatch(/Tandem\//);
  expect(contents(f)).toEqual({ '/dl/A_B_ C_ (123).epub': 'new' });
});

test('without a Downloads folder, as on iOS, the file stays in the cache for the caller to hand on', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }]);
  delete f.fs.DownloadDirectoryPath;
  f.fs.DocumentDirectoryPath = '/docs'; // out of the reader's sight, and never cleared
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer() })).resolves.toEqual({
    filename: 'T (123).epub',
    path: '/cache/T (123).epub',
    saveAsType: 'application/epub+zip',
  });
  expect(contents(f)).toEqual({ '/cache/T (123).epub': 'new' });
});

test.each([24, 29])('so it does on Android with API %i, where Downloads needs a permission', async version => {
  Platform.Version = version;
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }]);
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer() })).resolves.toEqual({
    filename: 'T (123).epub',
    path: '/cache/T (123).epub',
    saveAsType: 'application/epub+zip',
  });
  expect(contents(f)).toEqual({ '/cache/T (123).epub': 'new' });
});

test('without a remembered link the work page is loaded once; no link for the format is an error', async () => {
  const f = fakeFs([{ status: 200 }]);
  const fetchPage = jest.fn(async () => PAGE);
  await exportWork(123, 'azw3', 'T', { fs: f.fs, pacer: createPacer(), fetchPage });
  expect(fetchPage).toHaveBeenCalledWith('https://archiveofourown.org/works/123?view_adult=true');
  await expect(exportWork(123, 'mobi', 'T', { fs: f.fs, pacer: createPacer(), fetchPage })).rejects.toMatchObject({
    noDownload: 'no-link',
  });
  expect(f.calls).toHaveLength(1);
});

test('two works of the same title keep a file each', async () => {
  rememberDownloadLinks(123, PAGE);
  rememberDownloadLinks(456, PAGE.replace(/123/g, '456'));
  const f = fakeFs([{ status: 200, body: 'one' }, { status: 200, body: 'two' }]);
  const pacer = createPacer();
  await exportWork(123, 'epub', 'Winter Light', { fs: f.fs, pacer });
  await exportWork(456, 'epub', 'Winter Light', { fs: f.fs, pacer });
  expect(contents(f)).toEqual({ '/dl/Winter Light (123).epub': 'one', '/dl/Winter Light (456).epub': 'two' });
});

test('an earlier export survives failed downloads and web pages, and is replaced by a complete one', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs(
    [
      { status: 404 },
      { fail: new Error('network lost'), partial: true },
      { status: 200, type: 'text/html; charset=utf-8', body: '<html>log in</html>' },
      { status: 200 },
    ],
    { '/dl/T (123).epub': 'old' },
  );
  const pacer = createPacer();
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer })).rejects.toMatchObject({ status: 404 });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer })).rejects.toThrow('network lost');
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer })).rejects.toMatchObject({ noDownload: 'web-page' });
  expect(contents(f)).toEqual({ '/dl/T (123).epub': 'old' });
  await exportWork(123, 'epub', 'T', { fs: f.fs, pacer });
  expect(contents(f)).toEqual({ '/dl/T (123).epub': 'new' });
});

test.each(['android', 'ios'])("an HTML export that is AO3's login form or a Cloudflare challenge is refused (%s)", async os => {
  Platform.OS = os;
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs(
    [
      { status: 200, type: 'text/html', body: '<form><input name="user[password]" type="password"></form>' },
      { status: 200, type: 'text/html', body: '<script>window._cf_chl_opt={}</script>' },
      { status: 200, type: 'text/html', body: '<!DOCTYPE html><html><body>chapter text</body></html>' },
    ],
    { '/dl/T (123).html': 'old' },
  );
  const pacer = createPacer();
  await expect(exportWork(123, 'html', 'T', { fs: f.fs, pacer })).rejects.toMatchObject({ noDownload: 'web-page' });
  await expect(exportWork(123, 'html', 'T', { fs: f.fs, pacer })).rejects.toMatchObject({ noDownload: 'web-page' });
  expect(contents(f)).toEqual({ '/dl/T (123).html': 'old' });
  await exportWork(123, 'html', 'T', { fs: f.fs, pacer });
  expect(contents(f)['/dl/T (123).html']).toMatch(/chapter text/);
});

test('a copy that fails halfway leaves the earlier export, or nothing, in Downloads', async () => {
  rememberDownloadLinks(123, PAGE);
  const fromCache = from => from.startsWith('/cache/');
  const withOld = fakeFs([{ status: 200 }], { '/dl/T (123).epub': 'old' }, { failMove: fromCache });
  await expect(exportWork(123, 'epub', 'T', { fs: withOld.fs, pacer: createPacer() })).rejects.toThrow('copy failed');
  expect(contents(withOld)).toEqual({ '/dl/T (123).epub': 'old' });
  const first = fakeFs([{ status: 200 }], {}, { failMove: fromCache });
  await expect(exportWork(123, 'epub', 'T', { fs: first.fs, pacer: createPacer() })).rejects.toThrow('copy failed');
  expect(contents(first)).toEqual({});
});

test('a failed swap puts the earlier export back', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }], { '/dl/T (123).epub': 'old' }, {
    failMove: (from, to) => from.endsWith('.partial') && to === '/dl/T (123).epub',
  });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer() })).rejects.toThrow('copy failed');
  expect(contents(f)).toEqual({ '/dl/T (123).epub': 'old' });
});

test('two exports started together run one after the other', async () => {
  rememberDownloadLinks(123, PAGE);
  let release;
  const gate = new Promise(r => (release = r));
  const order = [];
  const f = fakeFs([{ status: 200, body: 'one' }, { status: 200, body: 'two' }]);
  const download = f.fs.downloadFile;
  f.fs.downloadFile = opts => {
    order.push(`start ${opts.toFile.split('-').pop()}`);
    const handle = download(opts);
    return { promise: (order.length === 1 ? gate : Promise.resolve()).then(() => handle.promise) };
  };
  const pacer = createPacer();
  const a = exportWork(123, 'epub', 'T', { fs: f.fs, pacer });
  const b = exportWork(123, 'epub', 'T', { fs: f.fs, pacer });
  await new Promise(r => setTimeout(r, 0));
  expect(order).toHaveLength(1);
  release();
  await a;
  await b;
  expect(order).toHaveLength(2);
  expect(contents(f)).toEqual({ '/dl/T (123).epub': 'two' });
});

test('a 429 starts a pause and the next export sends nothing; nothing is retried', async () => {
  rememberDownloadLinks(1, PAGE.replace(/123/g, '1'));
  const f = fakeFs([{ status: 429 }]);
  const pacer = createPacer();
  const blocked = [];
  await expect(
    exportWork(1, 'epub', 'T', { fs: f.fs, pacer, onBlocked: at => blocked.push(at) }),
  ).rejects.toBeInstanceOf(RateLimitedError);
  expect(blocked).toHaveLength(1);
  expect(pacer.blockedUntil()).toBeGreaterThan(Date.now());
  await expect(exportWork(1, 'epub', 'T', { fs: f.fs, pacer })).rejects.toBeInstanceOf(RateLimitedError);
  expect(f.calls).toHaveLength(1);
});

test('an unknown format is refused before anything is sent', async () => {
  const f = fakeFs([]);
  const fetchPage = jest.fn();
  await expect(exportWork(1, 'exe', 'T', { fs: f.fs, pacer: createPacer(), fetchPage })).rejects.toThrow('Unknown format');
  expect(f.calls).toHaveLength(0);
  expect(fetchPage).not.toHaveBeenCalled();
});

test('file names lose control characters and leading dots, and fit in 255 bytes', () => {
  expect(exportFileName('a\u0007b\n', 1, 'epub')).toBe('ab (1).epub');
  expect(exportFileName('   ', 7, 'html')).toBe('work_7.html');
  expect(exportFileName('..', '7/../x', 'html')).toBe('work_7.html');
  expect(exportFileName('.hidden', 7, 'html')).toBe('hidden (7).html');
  // A long title is cut, its number is not. What a swap adds has to fit, too.
  expect(exportFileName('x'.repeat(300), 900001, 'pdf')).toBe(`${'x'.repeat(191)} (900001).pdf`);
  for (const sign of ['x', '霧', '😀']) {
    const name = exportFileName(sign.repeat(300), 123456789, 'azw3');
    expect(name).toMatch(/. \(123456789\)\.azw3$/u);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(205);
    expect(Buffer.byteLength(`${name}.tandem-${Date.now()}-1000.previous`)).toBeLessThanOrEqual(255);
  }
});

test('when the earlier export cannot be set aside, it is left alone', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }], { '/dl/T (123).epub': 'old' }, {
    failMove: (from, to) => from === '/dl/T (123).epub' && to.endsWith('.previous'),
  });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer() })).rejects.toThrow('copy failed');
  expect(f.files.get('/dl/T (123).epub')).toBe('old');
  expect(contents(f)).toEqual({ '/dl/T (123).epub': 'old' });
});

test('a first export whose final move fails leaves nothing behind; ". .x" is not hidden', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }], {}, { failMove: (from, to) => from.endsWith('.partial') && to === '/dl/T (123).epub' });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer() })).rejects.toThrow('copy failed');
  expect(contents(f)).toEqual({});
  expect(exportFileName('. .hidden', 7, 'epub')).toBe('hidden (7).epub');
});
