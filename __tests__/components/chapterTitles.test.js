import { currentTitles, resultsRevision } from '../../main/components/WorkScreen/useChapterTitle';

jest.mock('@react-navigation/native', () => ({}));
jest.mock('../../main/translation/readerPrefs', () => ({}));
jest.mock('../../main/translation/configStore', () => ({}));
jest.mock('../../main/screens/translation/resultTranslation', () => ({}));

const given = { language: 'English', asked: 2, revision: 'zh|a', numbered: true };

test('nothing is sent before the settings are read', () => {
  expect(currentTitles(given, null)).toBeNull();
  expect(currentTitles(null, { on: true, revision: 'zh|a' })).toBeNull();
});

test('asking covers the provider and language of that moment only', () => {
  expect(currentTitles(given, { on: false, revision: 'zh|a' })).toBe(given);
  expect(currentTitles(given, { on: false, revision: 'zh|b' })).toBeNull();
  expect(currentTitles(given, { on: true, revision: 'zh|b' })).toEqual({ ...given, asked: 0, revision: 'zh|b' });
});

test('titles shown by the setting go with it', () => {
  expect(currentTitles({ ...given, asked: 0 }, { on: false, revision: 'zh|a' })).toBeNull();
});

test('the provider for results comes before the active one', () => {
  expect(resultsRevision({ resultsConfigId: 'a' }, { target: 'zh', activeId: 'b' })).toBe('zh|a');
  expect(resultsRevision({ resultsConfigId: null }, { target: 'zh', activeId: 'b' })).toBe('zh|b');
});
