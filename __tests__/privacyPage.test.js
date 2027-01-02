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

// staleLogin.js, login.js and logout.js (endLocalSession): only the page of somebody who is logged in has the button for logging out.
test('what stays when AO3 has ended the login', () => {
  expect(about('- **AO3 login:**')).toMatch(/AO3 has ended the session.*answers as it does to somebody who is not logged in, and has shown no page as logged in for two weeks.*user name and a remembered password then stay until you log in again and log out/);
  expect(about('- **Everything:**')).toMatch(/If AO3 has ended the session, log in once more first/);
});

// fetchWork.js (isReader)
test('what is left out of a work because the account hides it', () => {
  expect(page).toMatch(/\| Whether your AO3 account hides .*keeps the warnings and tags of your own works, which it knows by your stored user name \|/);
});

// readerPrefs.ts, DownloadQueue.js, updater.js
test('the lists of works in the key-value store', () => {
  expect(page).toMatch(/\| Most app .*translation you have turned on/);
  expect(page).toMatch(/\| Most app .*wait to be downloaded or could not be/);
  // Also the works that have left the library since.
  expect(page).toMatch(/\| Most app .*the complete works of which a check of your library did not find all chapters/);
  expect(about('- **Translations:**')).toMatch(/turned on are kept too/);
});

// The table "settings" (DatabaseManager.js); the rest of the settings are in the key-value store.
test('the settings that library.db has', () => {
  const row = page.split('\n').find(line => line.endsWith('(`library.db`) |'));
  for (const name of ['the theme', 'incognito mode', 'how works are listed', 'the size and the font of the text']) expect(row).toContain(name);
});

// requestManager.js, WebviewFetcher.jsx
test('what is noted about the bot check and the terms of AO3', () => {
  const row = page.split('\n').find(line => line.startsWith('| That AO3 checks its visitors for bots'));
  expect(row).toMatch(/a day at most.*terms of service.*AsyncStorage.*part of a backup/);
  // Backups.js carries every key that is not named there.
  const { DEVICE_ONLY_STORAGE_KEYS } = require('../main/translation/deviceOnlyKeys');
  expect(DEVICE_ONLY_STORAGE_KEYS).not.toEqual(expect.arrayContaining(['cf_domains']));
  expect(DEVICE_ONLY_STORAGE_KEYS).not.toEqual(expect.arrayContaining(['accepted_tos']));
});

// tagTranslation.jsx
test('what goes with all translations', () => {
  expect(about('- **Translations:**')).toMatch(/Deleting all of them includes .* the list of tags that a provider declined/);
});

// seriesLinks.js, quietWork.js
test('what is asked for with the session although nobody opened it', () => {
  expect(about('**AO3.**')).toMatch(/the page of its series with your session/);
  // With a new chapter it is the list of chapters, without one the work.
  expect(about('**AO3.**')).toMatch(/to make sure when a work seems to be complete, while/);
  // quietWork.js (showsAll) and fetchChapter.js (ONE_POSTED): a guest's page is not enough then.
  expect(about('**AO3.**')).toMatch(/if the author has put a chapter before the first one or taken one away/);
  expect(about('**AO3.**')).toMatch(/if the chapter to download was the only one of a work that has more by now/);
  // The systems of iOS and the Mac put the cookies on what a redirect asks for.
  expect(about('**AO3.**')).toMatch(/on iOS and on a Mac, when AO3 leads on to another page/);
  // quietWork.js (orFirstChapter): a slow chapter looks the same as one that is gone.
  expect(about('**AO3.**')).toMatch(/or does not send the page of a chapter in time \(then only the list of chapters/);
});

// linesOfLog.test.js watches over the lines themselves.
test('what the log of the device holds', () => {
  expect(about('Logs:')).toMatch(/leave out addresses, searches, titles and names/);
  expect(about('Logs:')).not.toMatch(/what you searched for|your AO3 user name/);
});
