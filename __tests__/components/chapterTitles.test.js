import React from 'react';
import { act, create } from 'react-test-renderer';
import {
  currentTitles,
  resultsRevision,
  useChapterTitle,
  useCurrentTitles,
} from '../../main/components/WorkScreen/useChapterTitle';

let mockOn = true;
let mockTranslated = {};
const mockAsked = jest.fn();
jest.mock('@react-navigation/native', () => ({ useFocusEffect: effect => require('react').useEffect(effect, [effect]) }));
jest.mock('../../main/translation/readerPrefs', () => ({
  loadReaderPrefs: async () => ({ translateResults: mockOn, resultsConfigId: 'a' }),
}));
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: async () => ({ target: 'zh', activeId: 'b' }) }));
jest.mock('../../main/screens/translation/resultTranslation', () => ({
  showsResult: (original, translation) => !!translation && translation !== original,
  useResultTranslation: (work, how) => {
    if (work) mockAsked(work, how?.revision);
    return { title: mockTranslated[work?.title] ?? null, madeBy: [], failed: false };
  },
}));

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

describe('in a reader opened before the title of the work was translated', () => {
  // As the page of the work hands it over then.
  const early = { title: 'Tea', language: 'English', asked: 0, revision: '', numbered: false };
  const row = async titles => {
    let shown;
    const Row = () => {
      shown = useChapterTitle('2. Chapter 2', useCurrentTitles(titles))?.shown;
      return null;
    };
    let tree;
    await act(async () => { tree = create(<Row />); });
    return { shown: () => shown, again: () => act(async () => tree.update(<Row />)), end: () => act(() => tree.unmount()) };
  };
  beforeEach(() => {
    mockOn = true;
    mockTranslated = {};
    mockAsked.mockClear();
  });

  test("AO3's own names follow it once it is", async () => {
    const chapter = await row(early);
    expect(chapter.shown()).toBeUndefined();
    mockTranslated = { Tea: '茶' };
    await chapter.again();
    expect(chapter.shown()).toBe('2. 第 2 章');
    expect(mockAsked).toHaveBeenCalledWith({ title: 'Tea', language: 'English' }, 'zh|a');
    chapter.end();
  });

  test('nothing is asked for without the setting, nor where the names are translated already', async () => {
    const done = await row({ ...early, numbered: true });
    expect(done.shown()).toBe('2. 第 2 章');
    done.end();
    mockOn = false;
    const off = await row(early);
    expect(off.shown()).toBeUndefined();
    off.end();
    expect(mockAsked).not.toHaveBeenCalled();
  });
});
