import { nextUp } from '../../main/utils/readingProgress';

const chapters = [{ id: 11 }, { id: 12 }, { id: 13 }];

test('a work not opened yet starts at its first chapter', () => {
  expect(nextUp(chapters, {})).toMatchObject({ index: 0, progress: 0, started: false, finished: false });
});

test('goes on in the first chapter not read to the end', () => {
  expect(nextUp(chapters, { 11: 1, 12: 0.42 })).toMatchObject({ index: 1, progress: 0.42, started: true, finished: false });
});

test('a read chapter leads to the next one, which has no progress yet', () => {
  expect(nextUp(chapters, { 11: 0.97 })).toMatchObject({ index: 1, progress: 0, started: true });
});

test('a skipped chapter comes first', () => {
  expect(nextUp(chapters, { 11: 1, 13: 1 })).toMatchObject({ index: 1, finished: false });
});

test('a finished work stays on its last chapter', () => {
  expect(nextUp(chapters, { 11: 1, 12: 1, 13: 0.98 })).toMatchObject({ index: 2, chapter: chapters[2], finished: true });
});

test('no chapters, nowhere to go', () => {
  expect(nextUp([], {})).toBeNull();
  expect(nextUp(undefined, {})).toBeNull();
});
