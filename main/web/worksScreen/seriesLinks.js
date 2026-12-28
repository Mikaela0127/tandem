import { RequestCancelledError } from '../ao3Pace';
import { extractPaginationInfo } from '../browse/fetchWorks';
import { forLog } from '../hideFromLog';
import getUrl from '../requestManager';
import { serializeElement } from './serializeHtml';

let DomParser = require('react-native-html-parser').DOMParser;
const parse = html => new DomParser().parseFromString(html, 'text/html');

// After the last chapter of a work AO3 has its number in each series, and links to the works before and after it. A
// guest, as whom the app asks for a chapter to download (requestManager.js), is not told of those for members: "Next
// Work" leads past them. The page of a series lists them all for the reader, and is no visit.

// Of one series. The first is enough for most, three for a long one unless many of its works are for members.
const MAX_PAGES = 5;

/** The number of a work in a series and the works beside it, as the reader sees them. Null where AO3 does not say. */
async function placeIn(series, workId, guestsNumber, signal) {
  const works = [];
  let perPage;
  let page = 1;
  for (let asked = 0; asked < MAX_PAGES; asked++) {
    console.log('Fetching a series');
    const url = `https://archiveofourown.org/series/${series}${page > 1 ? `?page=${page}` : ''}`;
    const doc = parse(await getUrl(url, true, { signal }));
    const listed = Array.from(doc?.getElementsByTagName('li') ?? [])
      .map(li => /^work_(\d+)$/.exec(li.getAttribute('id'))?.[1])
      .filter(Boolean);
    perPage ??= listed.length;
    listed.forEach((id, i) => { works[(page - 1) * perPage + i] = id; });

    const at = works.indexOf(String(workId));
    const isEnd = !listed.length || !extractPaginationInfo(doc).hasNext;
    if (at >= 0 && (works[at + 1] || isEnd)) return { number: at + 1, previous: works[at - 1], next: works[at + 1] };
    if (isEnd) return null;
    // Where a guest sees the one before it. Works for members can only put both further back.
    page = Math.max(page + 1, Math.ceil((guestsNumber - 1) / perPage));
  }
  return null;
}

/**
 * Puts right for the reader what a guest's page of a chapter says of the work's series. Where AO3 does not tell, only
 * their names stay: a link that leads past a work is worse than none, and the text is worth having without them.
 */
export async function linkSeriesAsReader(doc, workId, signal) {
  for (const entry of Array.from(doc.getElementById('series')?.getElementsByClassName('series', false) ?? [])) {
    const position = entry.getElementsByClassName('position', false)[0];
    const title = position?.getElementsByTagName('a')[0];
    const series = /\/series\/(\d+)/.exec(title?.getAttribute('href'))?.[1];
    if (!series) continue;
    const guestsNumber = Number(/\d+/.exec(position.textContent)?.[0] ?? 1);
    let place;
    try {
      place = await placeIn(series, workId, guestsNumber, signal);
    } catch (error) {
      if (error instanceof RequestCancelledError) throw error;
      console.warn('A series could not be read:', forLog(error));
    }
    const { number, previous, next } = place ?? {};
    const parts = [
      previous && `<a class="previous" href="/works/${previous}">← Previous Work</a>`,
      `<span class="position">Part ${number ? `${number} ` : ''}of ${serializeElement(title)}</span>`,
      next && `<a class="next" href="/works/${next}">Next Work →</a>`,
    ];
    const html = `<span class="series">${parts.filter(Boolean).join('<span class="divider"> </span>')}</span>`;
    entry.parentNode.replaceChild(parse(html).documentElement, entry);
  }
}
