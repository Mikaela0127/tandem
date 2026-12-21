// "Download as EPUB/...": AO3's own link, paced as interactive AO3 requests, never
// retried, written to a temp file and moved into Downloads only when complete.
jest.mock('react-native-fs', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('../../main/web/requestManager', () => jest.fn());
import { createPacer, RateLimitedError } from '../../main/web/ao3Pace';
import {
  downloadLinks,
  exportFileName,
  exportWork,
  forgetDownloadLinks,
  rememberDownloadLinks,
} from '../../main/web/download/exportWork';

const PAGE = `<li class="download"><ul class="expandable secondary">
  <li><a href="/downloads/123/Old_and_Gray.azw3?updated_at=1700000000">AZW3</a></li>
  <li><a href="/downloads/123/Old_and_Gray.epub?updated_at=1700000000">EPUB</a></li>
  <li><a href="/downloads/999/Other.pdf?updated_at=1">PDF</a></li>
  <li><a href="/downloads/123/Old_and_Gray.html?updated_at=1700000000&amp;x=1">HTML</a></li>
</ul></li>`;

// A file system of names mapped to contents. react-native-fs writes the file and
// calls `begin` only for a 2xx answer.
function fakeFs(answers, existing = {}, { failMoveTo } = {}) {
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
      exists: async p => files.has(p),
      unlink: async p => {
        files.delete(p);
      },
      moveFile: async (from, to) => {
        moves.push([from, to]);
        if (to === failMoveTo && from.startsWith('/cache/')) {
          files.set(to, 'half'); // a copy from the cache that failed halfway
          throw new Error('copy failed');
        }
        files.set(to, files.get(from));
        files.delete(from);
      },
    },
  };
}

beforeEach(() => forgetDownloadLinks());

test("AO3's links are read from the page, for this work only", () => {
  expect(downloadLinks(PAGE, 123)).toEqual({
    azw3: '/downloads/123/Old_and_Gray.azw3?updated_at=1700000000',
    epub: '/downloads/123/Old_and_Gray.epub?updated_at=1700000000',
    html: '/downloads/123/Old_and_Gray.html?updated_at=1700000000&x=1',
  });
  expect(downloadLinks('<p>no links</p>', 123)).toEqual({});
  expect(exportFileName('', 9, 'pdf')).toBe('work_9.pdf');
});

test('a remembered link is used without loading the page; the file lands under the title', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }]);
  const fetchPage = jest.fn();
  await expect(
    exportWork(123, 'epub', 'A/B: C?', { fs: f.fs, pacer: createPacer(), fetchPage, now: () => 5 }),
  ).resolves.toEqual({ filename: 'A_B_ C_.epub', path: '/dl/A_B_ C_.epub' });
  expect(fetchPage).not.toHaveBeenCalled();
  expect(f.calls[0].fromUrl).toBe('https://archiveofourown.org/downloads/123/Old_and_Gray.epub?updated_at=1700000000');
  expect(f.calls[0].toFile).toBe('/cache/export-123-5.epub');
  expect(f.calls[0].headers['User-Agent']).toMatch(/Tandem\//);
  expect(f.moves).toEqual([['/cache/export-123-5.epub', '/dl/A_B_ C_.epub']]);
  expect([...f.files.keys()]).toEqual(['/dl/A_B_ C_.epub']);
});

test('without a remembered link the work page is loaded once; no link for the format is an error', async () => {
  const f = fakeFs([{ status: 200 }]);
  const fetchPage = jest.fn(async () => PAGE);
  await exportWork(123, 'azw3', 'T', { fs: f.fs, pacer: createPacer(), fetchPage });
  expect(fetchPage).toHaveBeenCalledWith('https://archiveofourown.org/works/123?view_adult=true');
  await expect(exportWork(123, 'pdf', 'T', { fs: f.fs, pacer: createPacer(), fetchPage })).rejects.toMatchObject({
    noDownload: 'no-link',
  });
  expect(f.calls).toHaveLength(1);
});

test('an earlier export survives a failed download, and is replaced by a complete one', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs(
    [
      { status: 404 },
      { fail: new Error('network lost'), partial: true },
      { status: 200, type: 'text/html; charset=utf-8', body: '<html>log in</html>' },
      { status: 200 },
    ],
    { '/dl/T.epub': 'old' },
  );
  const pacer = createPacer();
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer, now: () => 1 })).rejects.toMatchObject({ status: 404 });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer, now: () => 2 })).rejects.toThrow('network lost');
  // A login page in place of the file is refused.
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer, now: () => 3 })).rejects.toMatchObject({ noDownload: 'web-page' });
  expect([...f.files]).toEqual([['/dl/T.epub', 'old']]); // temp files gone, the old export kept
  expect(f.moves).toEqual([]);
  await exportWork(123, 'epub', 'T', { fs: f.fs, pacer, now: () => 4 });
  expect([...f.files]).toEqual([['/dl/T.epub', 'new']]);
});

test('a move that fails halfway puts the earlier export back', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }], { '/dl/T.epub': 'old' }, { failMoveTo: '/dl/T.epub' });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer(), now: () => 1 })).rejects.toThrow(
    'copy failed',
  );
  expect([...f.files]).toEqual([['/dl/T.epub', 'old']]);
});

test('file names lose control characters and are kept short', () => {
  expect(exportFileName('a\u0007b\n', 1, 'epub')).toBe('ab.epub');
  expect(exportFileName('x'.repeat(300), 1, 'pdf')).toBe(`${'x'.repeat(80)}.pdf`);
  expect(exportFileName('   ', 7, 'html')).toBe('work_7.html');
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

test('a first export whose move fails halfway leaves nothing in Downloads', async () => {
  rememberDownloadLinks(123, PAGE);
  const f = fakeFs([{ status: 200 }], {}, { failMoveTo: '/dl/T.epub' });
  await expect(exportWork(123, 'epub', 'T', { fs: f.fs, pacer: createPacer(), now: () => 1 })).rejects.toThrow(
    'copy failed',
  );
  expect([...f.files]).toEqual([]);
});
