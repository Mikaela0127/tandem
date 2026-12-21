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
// is complete, so a failed or cut-off download never replaces an earlier export.
import RNFS from 'react-native-fs';
import { ao3Pacer } from '../ao3Pace';
import getUrl from '../requestManager';
import { AO3_USER_AGENT } from '../userAgent';

export const EXPORT_FORMATS = ['azw3', 'epub', 'mobi', 'pdf', 'html'];
const AO3 = 'https://archiveofourown.org';

// File systems allow 255 bytes a name; 80 characters leave room for any script.
const MAX_NAME_CHARS = 80;

export function exportFileName(title, workId, format) {
  const cleaned = String(title || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .trim();
  const name = Array.from(cleaned).slice(0, MAX_NAME_CHARS).join('').trim() || `work_${workId}`;
  return `${name}.${format}`;
}

// The download links on an AO3 work or chapter page, by format.
export function downloadLinks(html, workId) {
  const links = {};
  const id = String(workId).replace(/[^0-9]/g, '');
  if (!id || typeof html !== 'string') return links;
  const re = new RegExp(`href="(/downloads/${id}/[^"/?#\\s]+\\.(azw3|epub|mobi|pdf|html)(?:\\?[^"#\\s]*)?)"`, 'g');
  for (const m of html.matchAll(re)) {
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

// Resolves to { filename, path } once the file is saved. Rejects with the pacer's
// RateLimitedError during a pause or on a 429, with an Error carrying `status` for
// any other answer that is not 200, or with one carrying `noDownload` when the work
// page has no link for the format or AO3 sent a web page instead of the file (a
// work only logged-in readers may see: this request carries no session).
export async function exportWork(
  workId,
  format,
  title,
  { fs = RNFS, pacer = ao3Pacer, fetchPage = url => getUrl(url), onBlocked, now = Date.now } = {},
) {
  if (!EXPORT_FORMATS.includes(format)) throw new Error(`Unknown format: ${format}`);
  const link = await linkFor(workId, format, fetchPage);
  const url = `${AO3}${link}`;
  const filename = exportFileName(title, workId, format);
  const dir = fs.DownloadDirectoryPath || fs.DocumentDirectoryPath;
  const path = `${dir}/${filename}`;
  const temp = `${fs.CachesDirectoryPath}/export-${String(workId).replace(/[^0-9]/g, '')}-${now()}.${format}`;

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
    if (result.statusCode === 200) {
      if (!(result.bytesWritten > 0) || (format !== 'html' && /text\/html/i.test(contentType))) {
        const error = new Error('AO3 sent a web page instead of the file');
        error.noDownload = 'web-page';
        throw error;
      }
      return;
    }
    // react-native-fs reads no headers on an error answer, so a 429 starts the
    // pacer's default pause rather than AO3's Retry-After.
    const error = new Error(`HTTP ${result.statusCode}`);
    error.status = result.statusCode;
    error.response = { status: result.statusCode };
    throw error;
  };

  try {
    await pacer.run(task, { url, onBlocked });
    await replaceWith(fs, temp, path);
  } finally {
    if (await fs.exists(temp).catch(() => false)) await fs.unlink(temp).catch(() => undefined);
  }
  return { filename, path };
}

// Puts the finished file at `path`. An earlier file there is set aside first (a
// rename in the same folder) and put back if the move fails: from the cache folder
// to Downloads the move is a copy, which can fail halfway.
async function replaceWith(fs, temp, path) {
  const aside = `${path}.previous`;
  const hadOld = await fs.exists(path);
  if (hadOld) {
    if (await fs.exists(aside)) await fs.unlink(aside);
    await fs.moveFile(path, aside);
  }
  try {
    await fs.moveFile(temp, path);
  } catch (err) {
    if (await fs.exists(path).catch(() => false)) await fs.unlink(path).catch(() => undefined);
    if (hadOld) await fs.moveFile(aside, path).catch(() => undefined);
    throw err;
  }
  if (hadOld) await fs.unlink(aside).catch(() => undefined);
}
