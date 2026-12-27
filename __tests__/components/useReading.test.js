// The place in a work on its card: read again when the reader has moved.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useReading } from '../../main/components/Library/useReading';
import { ProgressDAO } from '../../main/storage/dao/ProgressDAO';

global.IS_REACT_ACT_ENVIRONMENT = true;

const reader = new ProgressDAO({ executeSql: async () => [{ rows: { length: 0 } }] });
let place;
let shown;
let work = '7';
const progressDAO = { readingIn: jest.fn(async ids => new Map(ids.map(id => [String(id), place]))) };
function Card() {
  shown = useReading(work, progressDAO);
  return null;
}

test('after a chapter was opened and after a position was saved, in this work', async () => {
  place = { index: 0 };
  let tree;
  await act(async () => { tree = create(<Card />); });
  expect(shown).toEqual({ index: 0 });

  place = { index: 1 };
  await act(async () => reader.setLastRead('7', 72));
  expect(shown).toEqual({ index: 1 });

  place = { index: 1, progress: 0.4 };
  await act(async () => reader.set('7', 72, 0.4));
  expect(shown).toEqual({ index: 1, progress: 0.4 });

  progressDAO.readingIn.mockClear();
  await act(async () => reader.setLastRead('8', 81));
  await act(async () => tree.unmount());
  await act(async () => reader.setLastRead('7', 73));
  expect(progressDAO.readingIn).not.toHaveBeenCalled();
});

test('what is no work has none, and nobody asks for it', async () => {
  work = null;
  progressDAO.readingIn.mockClear();
  let tree;
  await act(async () => { tree = create(<Card />); });
  await act(async () => reader.setLastRead('7', 74));
  expect(shown).toBe(null);
  expect(progressDAO.readingIn).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
});
