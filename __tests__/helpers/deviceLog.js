import fs from 'fs';
import vm from 'vm';
import { Request, Response } from 'whatwg-fetch';

// React Native's own console, and the lines that it hands to the device's log.
export function deviceLog() {
  const lines = [];
  const device = { __DEV__: false, nativeLoggingHook: line => lines.push(line) };
  device.global = device;
  vm.runInNewContext(fs.readFileSync(require.resolve('@react-native/js-polyfills/console.js'), 'utf8'), device);
  return { console: device.console, lines };
}

export const SESSION = 'made-up-session';

// ky's error for a page that AO3 refused, with the login session in the headers of the answer. The answer
// is made by the fetch of React Native: its fields can be listed, those of Node's cannot.
export function refusedPage(status, url) {
  return Object.assign(new Error(`Request failed with status code ${status}: GET ${url}`), {
    name: 'HTTPError',
    response: new Response('<h1>Error</h1>', {
      status,
      url,
      headers: { 'Retry-After': '60', 'Set-Cookie': `_otwarchive_session=${SESSION}; path=/; HttpOnly` },
    }),
    request: new Request(url),
    options: { method: 'GET' },
  });
}
