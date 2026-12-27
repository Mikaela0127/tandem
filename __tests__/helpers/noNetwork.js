// Runs before every test file (jest.config.js). A test that forgets to replace `fetch` must not
// ask a real site: AO3 allows a number of requests per address and refuses everybody behind it.
function refuse(target) {
  const address = target?.url ?? target?.href ?? target?.host ?? target;
  throw new Error(`No network in tests: ${address}. Replace fetch in this test.`);
}

global.fetch = async target => refuse(target);
for (const name of ['http', 'https']) {
  Object.assign(require(name), { get: refuse, request: refuse });
}
