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

describe('with the chapters that were read, the one read last first', () => {
  test('goes on in that one, whatever was left unread before it', () => {
    expect(nextUp(chapters, { 11: 0.6, 12: 0.42 }, [12, 11])).toMatchObject({ index: 1, progress: 0.42, finished: false });
    expect(nextUp(chapters, { 11: 0.6, 12: 0.42 }, [11, 12])).toMatchObject({ index: 0, progress: 0.6 });
  });

  test('also when nothing of it was saved', () => {
    expect(nextUp(chapters, {}, [12])).toMatchObject({ index: 1, progress: 0, started: true });
    expect(nextUp(chapters, {}, [11])).toMatchObject({ index: 0, progress: 0, started: false });
  });

  test('read to its end, it leads to the next one that was not', () => {
    expect(nextUp(chapters, { 11: 0.6, 12: 1 }, [12])).toMatchObject({ index: 2, progress: 0, finished: false });
    expect(nextUp(chapters, { 11: 1, 12: 1 }, [11])).toMatchObject({ index: 2, finished: false });
  });

  test('the last chapter read to its end finishes the work, also with one left before it', () => {
    expect(nextUp(chapters, { 11: 0.6, 13: 1 }, [13])).toMatchObject({ index: 2, finished: true, started: true });
  });

  test('passes over chapters the work no longer has', () => {
    expect(nextUp(chapters, { 11: 1, 12: 0.3 }, [99, null, 12, 11])).toMatchObject({ index: 1, progress: 0.3 });
    expect(nextUp(chapters, { 11: 0.2 }, [99])).toMatchObject({ index: 0, progress: 0.2 });
  });

  test('takes an id as a number or as text', () => {
    expect(nextUp(chapters, {}, ['12']).index).toBe(1);
    expect(nextUp([{ id: '11' }, { id: '12' }], {}, [12]).index).toBe(1);
  });
});
