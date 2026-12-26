// helpers/noNetwork.js runs before every test file. The addresses here do not exist, so that
// nothing would be asked of a real site if it were missing.
import http from 'http';
import https from 'https';

const URL_TEXT = 'https://site.invalid/autocomplete/fandom?term=x';

describe('tests and the network', () => {
  test('fetch asks nobody and names the address that was meant', async () => {
    await expect(fetch(URL_TEXT)).rejects.toThrow(`No network in tests: ${URL_TEXT}`);
    await expect(fetch(new URL(URL_TEXT))).rejects.toThrow(URL_TEXT);
    await expect(fetch(new global.Request(URL_TEXT))).rejects.toThrow(URL_TEXT);
  });

  test("Node's own ways out are closed, too", () => {
    for (const module of [http, https]) {
      expect(() => module.get(URL_TEXT)).toThrow('No network in tests');
      expect(() => module.request({ host: 'site.invalid' })).toThrow('No network in tests: site.invalid');
    }
  });
});
