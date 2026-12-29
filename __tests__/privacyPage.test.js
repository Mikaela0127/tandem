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

// readerPrefs.ts, DownloadQueue.js, updater.js
test('the lists of works in the key-value store', () => {
  expect(page).toMatch(/\| Most app .*translation you have turned on/);
  expect(page).toMatch(/\| Most app .*wait to be downloaded or could not be/);
  // Also the works that have left the library since.
  expect(page).toMatch(/\| Most app .*the complete works of which a check of your library did not find all chapters/);
  expect(about('- **Translations:**')).toMatch(/turned on are kept too/);
});

// seriesLinks.js, quietWork.js
test('what is asked for with the session although nobody opened it', () => {
  expect(about('**AO3.**')).toMatch(/the page of its series with your session/);
  // With a new chapter it is the list of chapters, without one the work.
  expect(about('**AO3.**')).toMatch(/to make sure when a work seems to be complete, while/);
  // The systems of iOS and the Mac put the cookies on what a redirect asks for.
  expect(about('**AO3.**')).toMatch(/on iOS and on a Mac, when AO3 leads on to another page/);
});

// linesOfLog.test.js watches over the lines themselves.
test('what the log of the device holds', () => {
  expect(about('Logs:')).toMatch(/leave out addresses, searches, titles and names/);
  expect(about('Logs:')).not.toMatch(/what you searched for|your AO3 user name/);
});
