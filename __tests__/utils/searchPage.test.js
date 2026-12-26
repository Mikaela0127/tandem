// The page of the last words is kept for ten minutes, for the same reader.
import { newPage, pageLeft } from '../../main/utils/searchPage';
import { loginStamp } from '../../main/web/account/login';
import { endSessionGeneration } from '../../main/web/account/staleLogin';

jest.mock('../../main/web/account/login', () => ({ loginStamp: jest.fn(() => 5) }));

beforeEach(() => {
  jest.useFakeTimers();
  loginStamp.mockReturnValue(5);
});
afterEach(() => jest.useRealTimers());

test('what the page wrote is there again, for the last words alone', () => {
  expect(pageLeft('tea')).toBe(null);
  const page = newPage('tea');
  page.found.tags = ['Green tea'];
  page.place = 840;
  expect(pageLeft('tea')).toMatchObject({ found: { tags: ['Green tea'] }, place: 840 });
  expect(pageLeft('coffee')).toBe(null);
  newPage('coffee');
  expect(pageLeft('tea')).toBe(null);
  expect(pageLeft('coffee')).toMatchObject({ found: {}, place: 0 });
});

test('for ten minutes, and not when the clock was turned back', () => {
  newPage('tea');
  jest.advanceTimersByTime(10 * 60 * 1000 - 1);
  expect(pageLeft('tea')).not.toBe(null);
  jest.advanceTimersByTime(1);
  expect(pageLeft('tea')).toBe(null);
  newPage('tea');
  jest.setSystemTime(Date.now() - 1000);
  expect(pageLeft('tea')).toBe(null);
});

test.each([
  ['a login begins', () => loginStamp.mockReturnValue(null)],
  ['a login ends', () => loginStamp.mockReturnValue(6)],
  ['a logout', () => endSessionGeneration()],
])('not after %s', (_name, happens) => {
  newPage('tea');
  happens();
  expect(pageLeft('tea')).toBe(null);
});
