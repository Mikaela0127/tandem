// The AO3 User-Agent states the real system and names the app.
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
import { AO3_USER_AGENT, buildUserAgent } from '../../main/web/userAgent';

test('Android, iPhone and iPad', () => {
  expect(buildUserAgent({ os: 'android', release: '16', appVersion: 'V0.1.1' })).toBe(
    'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Tandem/0.1.1',
  );
  expect(buildUserAgent({ os: 'ios', release: '19.2', appVersion: '0.1.1' })).toBe(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile Tandem/0.1.1',
  );
  expect(buildUserAgent({ os: 'ios', release: '', appVersion: '0.1.1' })).toBe(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile Tandem/0.1.1',
  );
  expect(buildUserAgent({ os: 'ios', release: '19.2', isPad: true, appVersion: '0.1.1' })).toBe(
    'Mozilla/5.0 (iPad; CPU OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile Tandem/0.1.1',
  );
});

test('a Mac, which is not taken for the iPad whose code it runs', () => {
  expect(buildUserAgent({ os: 'ios', release: '27.3', isPad: true, isMac: true, appVersion: '0.1.7' })).toBe(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Tandem/0.1.7',
  );
});

test("the app's own value names Tandem and never claims Windows or Chrome", () => {
  expect(AO3_USER_AGENT).toMatch(/^Mozilla\/5\.0 \(Linux; Android 16\) .* Tandem\/\d/);
  expect(AO3_USER_AGENT).not.toMatch(/Windows|Chrome/);
});
