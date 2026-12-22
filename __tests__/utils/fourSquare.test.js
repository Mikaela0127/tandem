import { fourSquareSymbols } from '../../main/utils/fourSquare';

const NONE_APPLY = 'No Archive Warnings Apply';
const CHOSE_NOT = 'Creator Chose Not To Use Archive Warnings';
const warnings = (warningStatus, tags) => fourSquareSymbols({ warningStatus, warnings: tags }).warnings;
const category = name => fourSquareSymbols({ category: name }).category;
const status = work => fourSquareSymbols(work).status;

test('rating', () => {
  expect(fourSquareSymbols({ rating: 'Teen And Up Audiences' }).rating).toBe('teen');
  expect(fourSquareSymbols({ rating: 'Not Rated' }).rating).toBe('unknown');
  expect(fourSquareSymbols({}).rating).toBe('unknown');
});

test('category: one, several, none, not known', () => {
  expect(category('F/F')).toBe('ff');
  expect(category('Gen')).toBe('gen');
  expect(category('F/M, M/M')).toBe('multi');
  expect(category('Multi')).toBe('multi');
  expect(category('No category')).toBeNull();
  expect(category('None')).toBeNull();
  expect(category('Default')).toBe('unknown');
  expect(category(null)).toBe('unknown');
});

test('warnings: a real one, then the choice not to warn, then none', () => {
  expect(warnings('Yes', ['Major Character Death', CHOSE_NOT])).toBe('yes');
  expect(warnings('No', [NONE_APPLY, CHOSE_NOT])).toBe('unspecified');
  expect(warnings(CHOSE_NOT, [NONE_APPLY])).toBe('unspecified');
  expect(warnings('Choose Not To Use Archive Warnings', [])).toBe('unspecified');
  expect(warnings('No', [NONE_APPLY])).toBeNull();
});

test('warnings that were not read are not shown as none', () => {
  expect(warnings('No', [])).toBe('unknown');
  expect(warnings('NoWarningsApply', undefined)).toBe('unknown');
});

test('completion', () => {
  expect(status({ isCompleted: true })).toBe('complete');
  expect(status({ isCompleted: null, currentChapter: 3, chapterCount: 3 })).toBe('complete');
  expect(status({ isCompleted: null, currentChapter: 3, chapterCount: '?' })).toBe('inProgress');
  expect(status({ isCompleted: false, currentChapter: '?', chapterCount: '?' })).toBe('inProgress');
  expect(status({ isCompleted: null, currentChapter: 0, chapterCount: 10 })).toBe('inProgress');
  // An external work has no chapters to go by.
  expect(status({ isCompleted: null, currentChapter: '?', chapterCount: '?' })).toBe('unknown');
});
