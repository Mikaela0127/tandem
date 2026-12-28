// What PRIVACY.md says has to stay true when the app changes.
const fs = require('fs');
const path = require('path');

const page = fs.readFileSync(path.join(__dirname, '..', 'PRIVACY.md'), 'utf8');
/** The paragraph, or the entry of a list, that starts so, in one line. */
const about = start => page.split(/\n\n|\n(?=- )/).find(part => part.trimStart().startsWith(start))?.replace(/\s+/g, ' ');

test('links to AO3 open in the app', () => {
  expect(about('**Links.**')).toMatch(/AO3 open in the app/);
});

test('what a logout leaves behind', () => {
  expect(about('- **AO3 login:**')).toMatch(/creators' styles, warnings or additional tags/);
  // memberWorks.js keeps two lists.
  expect(about('- **AO3 login:**')).toMatch(/not revealed yet/);
  expect(page).toMatch(/\| The numbers of up to 1,000 works .*not revealed yet/);
});

// seriesLinks.js, quietWork.js
test('what is asked for with the session although nobody opened it', () => {
  expect(about('**AO3.**')).toMatch(/the page of its series with your session/);
  expect(about('**AO3.**')).toMatch(/once to make sure when a work seems to be complete without a new chapter/);
});

// linesOfLog.test.js watches over the lines themselves.
test('what the log of the device holds', () => {
  expect(about('Logs:')).toMatch(/leave out addresses, searches, titles and names/);
  expect(about('Logs:')).not.toMatch(/what you searched for|your AO3 user name/);
});
