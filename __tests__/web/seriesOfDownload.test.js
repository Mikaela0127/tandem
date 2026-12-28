// After the last chapter AO3 links the works before and after this one in its series. The app asks for a chapter to
// download as a guest (guestRequests.test.js), who is not told of those for members. Here the made-up AO3 has series,
// too, after its public source: SeriesHelper#series_data_for_work, series#show, views/series and views/works.
import { fakeAo3, refused, tooSlow } from '../helpers/fakeAo3';

const mockPhone = { platform: 'android', storage: new Map() };
jest.mock('react-native', () => ({
  Platform: { get OS() { return mockPhone.platform; } },
  DeviceEventEmitter: { emit: () => {} },
  Dimensions: { get: () => ({ width: 411, height: 914 }) },
  PixelRatio: { getFontScale: () => 1 },
}));
jest.mock('ky', () => ({ __esModule: true, default: { get: (...args) => mockPhone.ao3.get(...args) } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockPhone.storage.get(key) ?? null,
    setItem: async (key, value) => { mockPhone.storage.set(key, value); },
  },
}));
jest.mock('react-native-fs', () => ({ DocumentDirectoryPath: '/doc' }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn(), hide: jest.fn() }));
jest.mock('../../main/app', () => ({ navigationRef: {} }));
jest.mock('../../main/web/WebviewFetcher', () => ({}));
jest.mock('../../main/storage/Credentials', () => ({ getLastLogin: async () => mockPhone.lastLogin, setLastLogin: async () => {} }));
jest.mock('../../main/web/account/login', () => ({ isLoginInProgress: () => false, loginStamp: () => 0 }));
jest.mock('../../main/web/account/logout', () => ({}));
// The real pace, but nobody waits for it.
jest.mock('../../main/web/ao3Pace', () => {
  const real = jest.requireActual('../../main/web/ao3Pace');
  return { ...real, ao3Pacer: real.createPacer({ sleep: async () => {} }) };
});

// ITEMS_PER_PAGE in config.yml.
const PER_PAGE = 25;
const text = id => `Text of chapter ${id}.`;
const WORK = { id: '7', title: 'A Title', chapters: [71, 72].map(id => ({ id, text: text(id) })) };
const forMembers = id => ({ id, membersOnly: true });
const seenBy = (parts, isReader) =>
  parts.map(part => part.id ?? part).filter((_, i) => isReader || !parts[i].membersOnly);

function linksOf({ id, title, parts }, isReader) {
  const works = seenBy(parts, isReader);
  const at = works.indexOf(7);
  const divider = '<span class="divider"> </span>';
  const previous = at > 0 ? `<a class="previous" href="/works/${works[at - 1]}">&#8592; Previous Work</a>${divider}` : '';
  const next = at < works.length - 1 ? `${divider}<a class="next" href="/works/${works[at + 1]}">Next Work &#8594;</a>` : '';
  const position = `<span class="position">Part ${at + 1} of <a href="/series/${id}">${title}</a></span>`;
  return `<span class="series">${previous}${position}${next}</span>`;
}

// The page of a reader who has the additional tags hidden.
function seriesPage({ id, parts }, isReader, page) {
  const works = seenBy(parts, isReader);
  const blurbs = works.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(work => `<li id="work_${work}" class="work blurb group" role="article">
<h4 class="heading"><a href="/works/${work}">A Title</a></h4>
<ul class="tags commas"><li class="freeforms" id="work_${work}_category_freeforms"><strong>Show additional tags</strong></li></ul></li>`);
  const last = Math.ceil(works.length / PER_PAGE);
  const toPage = (_, i) => (i + 1 === page ? `<li><span class="current">${page}</span></li>` : `<li><a href="/series/${id}?page=${i + 1}">${i + 1}</a></li>`);
  const pagination = last > 1 ? `<ol class="pagination actions" role="navigation">${Array.from({ length: last }, toPage).join('')}</ol>` : '';
  return `<html><body>${isReader ? '<a href="/users/logout">Log Out</a>' : '<a href="/users/login">Log In</a>'}
<div id="main">${pagination}<ul class="series work index group">${blurbs.join('')}</ul>${pagination}</div></body></html>`;
}

let ao3;
let fetchChapter;

/** `series`: those that the work is in, { id, title, parts }, a part being the id of a work or `forMembers` of one. */
function start({ series, ...state }) {
  jest.resetModules();
  mockPhone.storage.clear();
  ao3 = fakeAo3({ work: WORK, account: {}, platform: mockPhone.platform, ...state });
  mockPhone.lastLogin = ao3.account ? new Date().toISOString() : null;
  const { get } = ao3;
  const block = html => {
    const items = series.map(one => `<li>${linksOf(one, html.includes('/users/logout'))}</li>`).join('');
    return `<div class="afterword preface group"><div id="series" class="series module">
<h3 class="heading">Series this work belongs to:</h3><ul>${items}</ul></div></div>`;
  };
  mockPhone.ao3 = {
    get: (url, options) => {
      const answer = get(url, options);
      const [address, id, page] = /\/series\/(\d+)(?:\?page=(\d+))?$/.exec(url) ?? [];
      return {
        text: async () => {
          if (id) {
            const other = ao3.instead('session', address);
            if (other instanceof Error) throw other;
            const isReader = options.credentials !== 'omit' && !!ao3.account;
            return other ?? seriesPage(series.find(one => String(one.id) === id), isReader, Number(page ?? 1));
          }
          const html = await answer.text();
          // At the end of #workskin.
          const hasEnd = html.includes(ao3.work.chapters.at(-1).text);
          return hasEnd ? html.replace(/(?=(<\/div>){3}<\/body>)/, block(html)) : html;
        },
      };
    },
  };
  ({ fetchChapter } = require('../../main/web/worksScreen/fetchChapter'));
}
const save = async (id, signal) => (await fetchChapter('7', id, true, signal))[0];
const read = async id => {
  const [html] = await fetchChapter('7', id);
  ao3.sinceThen();
  return html;
};

beforeEach(() => {
  for (const how of ['log', 'warn', 'error']) jest.spyOn(console, how).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const LAST = 'guest /works/7/chapters/72?view_adult=true';
const inSeries = (...parts) => [{ id: 5, title: 'Tom &amp; Jerry', parts }];
const NAME_ONLY = '<li><span class="series"><span class="position">Part of <a href="/series/5">Tom &amp; Jerry</a></span></span></li>';

describe.each(['android', 'ios'])('on %s', platform => {
  beforeEach(() => { mockPhone.platform = platform; });

  test.each([
    ['the next one is for members', [6, 7, forMembers(8), 9], ['Part 2 of', '/works/6', '/works/8']],
    ['the one before is', [forMembers(6), 7, 8], ['Part 2 of', '/works/6', '/works/8']],
    ['only the number tells', [forMembers(5), 6, 7], ['Part 3 of', '/works/6']],
    ['the last ones are', [6, 7, forMembers(8), forMembers(9)], ['Part 2 of', '/works/6', '/works/8']],
    ['none is', [6, 7, 8], ['Part 2 of', '/works/6', '/works/8']],
    ['there is no other one yet', [7], ['Part 1 of']],
  ])('a download ends with the links of the reader where %s', async (_, parts, said) => {
    start({ series: inSeries(...parts) });
    const own = await read(72);
    for (const part of said) expect(own).toContain(part);
    expect(await save(72)).toBe(own);
    expect(ao3.sinceThen()).toEqual({ asked: [LAST, 'session /series/5'], visits: 0 });
  });

  test('so does the only chapter, for each series of its work', async () => {
    const series = [...inSeries(6, 7, forMembers(8), 9), { id: 4, title: 'Another', parts: [forMembers(3), 7] }];
    for (const planned of [1, '?']) {
      start({ work: { ...WORK, chapters: WORK.chapters.slice(0, 1), planned }, series });
      const own = await read(-7);
      expect(own).toContain('/works/3');
      expect(await save(-7)).toBe(own);
      expect(ao3.sinceThen()).toEqual({
        asked: ['guest /works/7?view_adult=true&view_full_work=true', 'session /series/5', 'session /series/4'], visits: 0,
      });
    }
  });

  test('no series is asked for where the page says nothing of one, or is the reader\'s own', async () => {
    const series = inSeries(6, 7, forMembers(8), 9);
    start({ series });
    await save(71);
    expect(ao3.sinceThen().asked).toEqual([LAST.replace('72', '71')]);
    start({ series, account: null });
    expect(await save(72)).toContain('/works/9');
    expect(ao3.sinceThen().asked).toEqual([LAST.replace('guest', 'session')]);
    start({ series, work: { ...WORK, membersOnly: true } });
    expect(await save(72)).toContain('/works/8');
    expect(ao3.sinceThen().asked).toEqual(platform === 'ios' ? [LAST] : [LAST, LAST.replace('guest', 'session')]);
  });
});

test.each([
  ['is refused', () => refused(503)],
  ['is gone', () => refused(404)],
  ['comes too late', () => tooSlow('/series/5')],
  ['has to wait for a long pause', () => refused(429, '', { 'Retry-After': '900' })],
  ['is held up by a check for bots', () => refused(403, '<script>window._cf_chl_opt={}</script>')],
  ['does not come without a network', () => new TypeError('Network request failed')],
  ['is that of a Wi-Fi network', () => '<html><body><ul><li>Accept</li></ul></body></html>'],
  ['is empty', () => ''],
  ['does not have the work any more', () => seriesPage({ id: 5, parts: [6, 8] }, true, 1)],
  ['cannot be read', () => seriesPage({ id: 5, parts: Array(PER_PAGE + 1).fill(7) }, true, 1).replace(/id="work_/g, 'id="')],
])('a text is saved, without a link that could be wrong, when the page of its series %s', async (_, answer) => {
  start({ series: inSeries(6, 7, forMembers(8), 9) });
  ao3.instead = (who, address) => (address.startsWith('/series/') ? answer() : undefined);
  const saved = await save(72);
  expect(saved).toContain(text(72));
  expect(saved).toContain(NAME_ONLY);
  expect(ao3.sinceThen().asked).toEqual([LAST, 'session /series/5']);
});

test('a download that is cancelled while it waits for the series is none', async () => {
  start({ series: inSeries(6, 7, forMembers(8)) });
  const job = new AbortController();
  ao3.meanwhile = async () => job.abort();
  await expect(save(72, job.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(ao3.sinceThen().asked).toEqual([LAST]);
});

describe('of a long series', () => {
  // `count` works, the one that is saved at `at`, and the first `hidden` of them for members.
  const long = (count, at, hidden = 0) => {
    const parts = Array.from({ length: count }, (_, i) => (i < hidden ? forMembers(1001 + i) : 1001 + i));
    parts[at - 1] = 7;
    return inSeries(...parts);
  };
  const pages = () => ao3.sinceThen().asked.slice(1).map(request => request.replace('session /series/5', '') || '?page=1');

  test.each([
    [3, 60, 0, [1]],
    [25, 60, 0, [1, 2]],
    [26, 60, 0, [1, 2]],
    [51, 60, 0, [1, 2, 3]],
    [60, 60, 0, [1, 3]],
    [190, 400, 0, [1, 8]],
    [80, 90, 30, [1, 2, 3, 4]],
  ])('no more pages are asked for than it takes: work %i of %i, %i before it for members', async (at, count, hidden, asked) => {
    start({ series: long(count, at, hidden) });
    const own = await read(72);
    expect(own).toContain(`Part ${at} of`);
    expect(await save(72)).toBe(own);
    expect(pages()).toEqual(asked.map(page => `?page=${page}`));
  });

  test('nor without end', async () => {
    start({ series: long(200, 190, 189) });
    expect(await save(72)).toContain(NAME_ONLY);
    expect(pages()).toHaveLength(5);
  });
});
