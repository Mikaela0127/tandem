// "Download as EPUB/PDF/...": one file from AO3's own download service, started by
// the reader, one at a time (the work screen disables the other formats meanwhile).
// AO3's download FAQ allows this.
//
// The link is the one AO3 itself puts on the work page,
// /downloads/<id>/<file name>.<format>?updated_at=<time>, remembered when the app
// loads the work page, or read from the page now. A made-up file name such as
// work.epub gets a 301, which react-native-fs follows without the app's headers.
//
// Both requests go through ao3Pace as interactive requests: during a pause AO3 asked
// for (HTTP 429) they fail at once without reaching AO3, and a 429 starts that pause
// for every other request. Nothing is retried automatically.
//
// The file is written to the cache folder first and moved into Downloads only once it
// is complete, so a failed or cut-off download never replaces an earlier export. iOS has
// no Downloads folder for apps, and Android 10 and older ask for a permission: there the
// file stays in the cache folder under its own name, and the caller hands it on and
// deletes it (utils/saveAs.js).
/* global atob */
import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { partReader } from '../../storage/fileChunks';
import { ao3Pacer } from '../ao3Pace';
import getUrl from '../requestManager';
import { AO3_USER_AGENT } from '../userAgent';

// The formats, each with the type that Android's save dialog is told. The dialog may add the
// usual ending of a type to the name. Not every Android knows the type of AZW3, so for that
// it is told the one that stands for any file.
const TYPES = {
  azw3: 'application/octet-stream',
  epub: 'application/epub+zip',
  mobi: 'application/x-mobipocket-ebook',
  pdf: 'application/pdf',
  html: 'text/html',
};
export const EXPORT_FORMATS = Object.keys(TYPES);
const AO3 = 'https://archiveofourown.org';

// File systems allow 255 bytes a name. The name gets a format (5 bytes at most) and,
// while it is replaced, a suffix (".tandem-<n>.previous", under 40 bytes).
const MAX_NAME_BYTES = 200;

function utf8Bytes(codePoint) {
  return codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
}

function digitsOf(workId) {
  return String(workId).replace(/[^0-9]/g, '');
}

// "Title (123456).epub". Without the number a second work of the same title would replace the
// first one's file: in Downloads, and on iOS after "Keep Both", which replaces the file as well.
export function exportFileName(title, workId, format) {
  const digits = digitsOf(workId);
  const number = digits && ` (${digits})`;
  const cleaned = String(title || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/^[\s.]+/, '')
    .trim();
  let name = '';
  let bytes = 0;
  for (const ch of cleaned) {
    bytes += utf8Bytes(ch.codePointAt(0));
    if (bytes > MAX_NAME_BYTES - number.length) break;
    name += ch;
  }
  name = name.trim();
  return name ? `${name}${number}.${format}` : `work_${digits || 'unknown'}.${format}`;
}

// The download links on an AO3 work or chapter page, by format.
export function downloadLinks(html, workId) {
  const links = {};
  const id = digitsOf(workId);
  if (!id || typeof html !== 'string') return links;
  // AO3's own download menu, ahead of anything a work or a comment contains.
  const start = html.indexOf('<li class="download"');
  const end = start < 0 ? -1 : html.indexOf('</ul>', start);
  const scope = start >= 0 && end > start ? html.slice(start, end) : html;
  const re = new RegExp(`href="(/downloads/${id}/[^"/?#\\\\\\s]+\\.(azw3|epub|mobi|pdf|html)(?:\\?[^"#\\\\\\s]*)?)"`, 'g');
  for (const m of scope.matchAll(re)) {
    if (!links[m[2]]) links[m[2]] = m[1].replace(/&amp;/g, '&');
  }
  return links;
}

// Links seen on work pages the app loaded, by work id. In memory only: a link names
// the work's last update, so an old one would only cost a redirect.
const remembered = new Map();
const REMEMBER_MAX = 50;

export function rememberDownloadLinks(workId, html) {
  const links = downloadLinks(html, workId);
  if (Object.keys(links).length === 0) return;
  const key = String(workId);
  remembered.delete(key);
  remembered.set(key, links);
  if (remembered.size > REMEMBER_MAX) remembered.delete(remembered.keys().next().value);
}

export function forgetDownloadLinks() {
  remembered.clear();
}

async function linkFor(workId, format, fetchPage) {
  const known = remembered.get(String(workId))?.[format];
  if (known) return known;
  const html = await fetchPage(`${AO3}/works/${encodeURIComponent(String(workId))}?view_adult=true`);
  rememberDownloadLinks(workId, html);
  const link = remembered.get(String(workId))?.[format];
  if (!link) {
    const error = new Error('AO3 offers no download for this work');
    error.noDownload = 'no-link';
    throw error;
  }
  return link;
}

// A page AO3 or Cloudflare sends in place of an HTML download: AO3's login form (a
// work only logged-in readers may see; this request carries no session) or a
// Cloudflare challenge. AO3 strips form fields from works, so a real download cannot
// contain the password field.
const NOT_A_DOWNLOAD = ['name="user[password]"', '_cf_chl_opt'];
const SNIFF_BYTES = 64 * 1024;

// Exports run one at a time, so two never share a temp or a set-aside name.
let exportTail = Promise.resolve();
let exportCount = 0;

// Resolves to { filename, path } once the file is saved, with `saveAsType` where the reader
// has yet to choose a place for it (for saveAs). Rejects with the pacer's RateLimitedError
// during a pause or on a 429, with an Error carrying `status` for any other answer that is
// not 200, or with one carrying `noDownload`: 'no-link' when the work page has no link for
// the format, 'web-page' when AO3 sent a page instead of the file.
export function exportWork(workId, format, title, options = {}) {
  const turn = exportTail.then(() => exportOnce(workId, format, title, options));
  exportTail = turn.catch(() => {});
  return turn;
}

async function exportOnce(
  workId,
  format,
  title,
  { fs = RNFS, pacer = ao3Pacer, fetchPage = url => getUrl(url), onBlocked, now = Date.now } = {},
) {
  if (!EXPORT_FORMATS.includes(format)) throw new Error(`Unknown format: ${format}`);
  const link = await linkFor(workId, format, fetchPage);
  const url = `${AO3}${link}`;
  const filename = exportFileName(title, workId, format);
  const toDownloads = fs.DownloadDirectoryPath && !(Platform.Version < 30);
  const path = `${toDownloads ? fs.DownloadDirectoryPath : fs.CachesDirectoryPath}/${filename}`;
  const tag = `${now()}-${++exportCount}`;
  const temp = `${fs.CachesDirectoryPath}/export-${digitsOf(workId)}-${tag}.${format}`;

  const task = async () => {
    let contentType = '';
    const result = await fs.downloadFile({
      fromUrl: url,
      toFile: temp,
      headers: { 'User-Agent': AO3_USER_AGENT },
      begin: res => {
        const headers = res?.headers ?? {};
        const key = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
        contentType = key ? String(headers[key]) : '';
      },
    }).promise;
    if (result.statusCode !== 200) {
      // react-native-fs reads no headers on an error answer, so a 429 starts the
      // pacer's default pause rather than AO3's Retry-After.
      const error = new Error(`HTTP ${result.statusCode}`);
      error.status = result.statusCode;
      error.response = { status: result.statusCode };
      throw error;
    }
    if (!(result.bytesWritten > 0) || (await notADownload(fs, temp, format, contentType))) {
      const error = new Error('AO3 sent a web page instead of the file');
      error.noDownload = 'web-page';
      throw error;
    }
  };

  try {
    await pacer.run(task, { url, onBlocked });
    await replaceWith(fs, temp, path, tag);
  } finally {
    if (await fs.exists(temp).catch(() => false)) await fs.unlink(temp).catch(() => undefined);
  }
  return toDownloads ? { filename, path } : { filename, path, saveAsType: TYPES[format] };
}

async function notADownload(fs, temp, format, contentType) {
  if (format !== 'html') return /text\/html/i.test(contentType);
  const head = await partReader(temp, fs)
    .then(read => read(SNIFF_BYTES, 0))
    .then(text => atob(text))
    .catch(() => '');
  return NOT_A_DOWNLOAD.some(mark => head.includes(mark));
}

// Puts the finished file at `path`. The slow part, the copy from the cache folder to
// Downloads, goes to a new name beside `path`, which stays untouched meanwhile; then
// two renames in the same folder swap it in, and an earlier file set aside is
// deleted only once the new one is in place (put back if the swap fails).
async function replaceWith(fs, temp, path, tag) {
  const staged = `${path}.tandem-${tag}.partial`;
  const aside = `${path}.tandem-${tag}.previous`;
  try {
    await fs.moveFile(temp, staged);
  } catch (err) {
    if (await fs.exists(staged).catch(() => false)) await fs.unlink(staged).catch(() => undefined);
    throw err;
  }
  const hadOld = await fs.exists(path);
  let setAside = false;
  try {
    if (hadOld) {
      await fs.moveFile(path, aside);
      setAside = true;
    }
    await fs.moveFile(staged, path);
  } catch (err) {
    if (await fs.exists(staged).catch(() => false)) await fs.unlink(staged).catch(() => undefined);
    // Whatever a failed move left at `path` goes, unless it is the earlier file
    // that could not be set aside.
    if (!hadOld || setAside) {
      if (await fs.exists(path).catch(() => false)) await fs.unlink(path).catch(() => undefined);
    }
    if (setAside) {
      await fs.moveFile(aside, path).catch(() => undefined);
    } else if (await fs.exists(aside).catch(() => false)) {
      await fs.unlink(aside).catch(() => undefined);
    }
    throw err;
  }
  if (setAside) await fs.unlink(aside).catch(() => undefined);
}
