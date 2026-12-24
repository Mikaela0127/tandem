/* global Response */
// Cloudflare's answers told from AO3's own (main/web/cloudflare.js).
import { isCFChallenge, refusalKind } from '../../main/web/cloudflare';

const answer = (status, html = '', headers = {}) => new Response(html, { status, headers });
const CHECK = '<script>window._cf_chl_opt={}</script>';

test("AO3's own 403 and 503 are not Cloudflare's", async () => {
  await expect(refusalKind(answer(503, '<h1>Error 503</h1><p>The server is overloaded</p>'))).resolves.toBeNull();
  await expect(refusalKind(answer(403, '<h1>Forbidden</h1>'))).resolves.toBeNull();
  // Every page of AO3 comes through Cloudflare, so its name in the headers says nothing.
  await expect(refusalKind(answer(503, 'busy', { server: 'cloudflare', 'cf-ray': 'x' }))).resolves.toBeNull();
});

test('a check is known by its header or by its page', async () => {
  for (const status of [403, 503]) {
    await expect(refusalKind(answer(status, '', { 'cf-mitigated': 'challenge' }))).resolves.toBe('cloudflare');
    await expect(refusalKind(answer(status, CHECK))).resolves.toBe('cloudflare');
  }
  expect(isCFChallenge(CHECK)).toBe(true);
  expect(isCFChallenge('<html>work</html>')).toBe(false);
});

test("Cloudflare's block page counts for a 403", async () => {
  const page = '<title>Attention Required! | Cloudflare</title><div id="cf-error-details"></div>';
  await expect(refusalKind(answer(403, page))).resolves.toBe('cloudflare');
  await expect(refusalKind(answer(503, page))).resolves.toBeNull();
});

test('a status only Cloudflare sends is unclear; any other is nothing', async () => {
  for (const status of [418, 520, 522, 525]) await expect(refusalKind({ status })).resolves.toBe('unclear');
  for (const status of [404, 429, 500, 502]) await expect(refusalKind(answer(status, CHECK))).resolves.toBeNull();
  await expect(refusalKind(undefined)).resolves.toBeNull();
});

test('a page that cannot be read is no sign of a check', async () => {
  const response = { status: 503, text: () => Promise.reject(new TypeError('Network request failed')) };
  await expect(refusalKind(response)).resolves.toBeNull();
});
