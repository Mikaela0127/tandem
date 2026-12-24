// AO3 dates have no time: the day must be the same in every time zone. A zone is fixed when
// the process starts, so this file runs itself once more in each of them.
import { execFileSync } from 'child_process';
import i18n from 'i18next';
import { dayBounds, dayKey, formatAO3Date, formatDate, parseListDate } from '../../main/utils/dates';
import { parseWorkElements } from '../../main/web/browse/fetchWorks';

jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));

const { DOMParser } = require('react-native-html-parser');

const midnightUTC = Date.UTC(2026, 11, 22);

beforeAll(() => {
  i18n.language = 'zh-Hans';
});
afterAll(() => {
  i18n.language = undefined;
});

if (!process.env.AO3_DATES_ZONE) {
  test.each(['America/Los_Angeles', 'UTC', 'Asia/Shanghai', 'Pacific/Kiritimati', 'America/Santiago'])(
    'the same in %s',
    zone => {
      execFileSync(process.execPath, [require.resolve('jest/bin/jest'), '--runTestsByPath', require.resolve('./ao3Dates.test.js')], {
        env: { ...process.env, TZ: zone, AO3_DATES_ZONE: zone },
        stdio: 'pipe',
      });
    },
    60000,
  );
} else {
  test('runs in the zone asked for', () => {
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(process.env.AO3_DATES_ZONE);
  });
}

test('the date of a work page shows as AO3 wrote it', () => {
  expect(formatAO3Date(new Date('2026-12-22').getTime())).toBe('2026/12/22');
  expect(formatAO3Date(new Date('2026-07-01').getTime())).toBe('2026/7/1');
  expect(formatAO3Date(new Date('1969-12-31').getTime())).toBe('1969/12/31');
});

test('the date of a list is the same value as that of the work page', () => {
  expect(parseListDate('22 Dec 2026')).toBe(new Date('2026-12-22').getTime());
  expect(parseListDate(' 01 Jul 2026 ')).toBe(new Date('2026-07-01').getTime());
  expect(parseListDate('yesterday')).toBeNull();
  expect(parseListDate('')).toBeNull();
  expect(parseListDate(null)).toBeNull();
});

test('a work in a list keeps its day', () => {
  const blurb = new DOMParser().parseFromString(
    '<ul><li id="work_7" class="work blurb group"><h4 class="heading"><a href="/works/7">Title</a></h4>' +
      '<h5 class="fandoms heading"><a href="/tags/A">A</a></h5>' +
      '<p class="datetime">22 Dec 2026</p><ul class="tags commas"></ul></li></ul>',
    'text/html',
  );
  const [work] = parseWorkElements([blurb.getElementById('work_7')]);
  expect(work.updated).toBe(midnightUTC);
  expect(formatAO3Date(work.updated)).toBe('2026/12/22');
});

test('the local midnight older versions stored from lists still shows its day', () => {
  expect(formatAO3Date(new Date(2026, 11, 22).getTime())).toBe('2026/12/22');
});

test("a moment with a time stays in the phone's time zone", () => {
  const lateEvening = new Date(2026, 11, 22, 23, 30).getTime();
  const earlyMorning = new Date(2026, 11, 22, 0, 30).getTime();
  expect(formatAO3Date(lateEvening)).toBe('2026/12/22');
  expect(formatDate(lateEvening)).toBe('2026/12/22');
  expect(formatDate(earlyMorning)).toBe('2026/12/22');
});

test('the calendar of the history counts days in the time zone of the phone', () => {
  const early = new Date(2026, 11, 22, 0, 30).getTime();
  const late = new Date(2026, 11, 22, 23, 30).getTime();
  expect([dayKey(early), dayKey(late)]).toEqual(['2026-12-22', '2026-12-22']);
  const [start, end] = dayBounds('2026-12-22', null);
  expect(start).toBe(new Date(2026, 11, 22).getTime());
  expect(end).toBe(new Date(2026, 11, 23).getTime() - 1);
  expect(dayBounds('2026-12-22', '2026-12-24')[1]).toBe(new Date(2026, 11, 25).getTime() - 1);
});

test('every moment of a year lies in the bounds of its own day, also when clocks change', () => {
  for (let at = Date.UTC(2026, 0, 2); at < Date.UTC(2027, 0, 2); at += 1800000) {
    const [start, end] = dayBounds(dayKey(at), null);
    if (at < start || at > end) throw new Error(new Date(at).toISOString());
  }
});
