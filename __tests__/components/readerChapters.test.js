// The list of chapters in the reader: it stands at the open chapter from the start, in a work of any length.
import React from 'react';
import { act, create } from 'react-test-renderer';
import ReaderChapters from '../../main/components/Reader/ReaderChapters';
import { themes } from '../../main/utils/themes';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.useFakeTimers();
global.requestAnimationFrame = callback => setTimeout(callback, 16);

let mockHeight = 800;
let mockMeasured = true; // the rows have their places
const mockMoves = [];
jest.mock('react-native', () => {
  const { forwardRef, useImperativeHandle } = require('react');
  const FlatList = forwardRef((props, ref) => {
    useImperativeHandle(ref, () => ({
      scrollToIndex: ({ index, animated }) => {
        if (mockMeasured) mockMoves.push([props.data[index].id, animated]);
        else props.onScrollToIndexFailed({ index, averageItemLength: 52 });
      },
      scrollToOffset: ({ offset }) => mockMoves.push(['about', offset]),
    }));
    return require('react').createElement('List', props);
  });
  return {
    Dimensions: { get: () => ({ width: 360, height: mockHeight }) },
    FlatList,
    Platform: { select: options => options.default },
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/storage/dao/ProgressDAO', () => ({ onProgressSaved: () => () => {} }));
jest.mock('../../main/utils/readingProgress', () => ({ READ_AT: 0.95 }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));
jest.mock('../../main/components/WorkScreen/useChapterTitle', () => ({ useChapterTitle: () => null, useCurrentTitles: () => null }));
jest.mock('../../main/components/Reader/ReaderPanel', () => ({ PanelHeader: 'PanelHeader' }));

const chapters = count => Array.from({ length: count }, (_, i) => ({ id: i + 1, title: `${i + 1}. Part` }));
const progressDAO = { getProgressList: () => new Promise(() => {}) };

function open(count, chapter, props) {
  const opened = [];
  const given = { workId: 1, chapters: chapters(count), current: chapter - 1, shown: true, progressDAO, theme: themes.light, ...props };
  const element = more => <ReaderChapters {...given} onOpen={index => opened.push(index + 1)} onClose={() => {}} {...more} />;
  let tree;
  act(() => {
    tree = create(element());
  });
  const list = () => tree.root.findByType('List').props;
  return {
    opened,
    list,
    ids: () => list().data.map(({ id }) => id),
    seen: () => ![list().style].flat().some(style => style?.opacity === 0),
    row: at => list().renderItem({ item: list().data[at], index: at }).props,
    // The rows have been laid out.
    laidOut: () => act(() => list().onContentSizeChange(280, 900)),
    wait: () => act(() => jest.advanceTimersByTime(200)),
    show: more => act(() => tree.update(element(more))),
  };
}

beforeEach(() => {
  mockHeight = 800;
  mockMeasured = true;
  mockMoves.length = 0;
});

test('in the middle of a long work it begins shortly before the open chapter, and gets the rest right after', () => {
  const panel = open(167, 100);
  expect(panel.seen()).toBe(true);
  expect(panel.ids()[0]).toBe(97);
  expect(panel.row(3)).toMatchObject({ index: 99, selected: true });
  expect(panel.row(2).selected).toBe(false);
  // The second of two quick taps on the button that opens it falls on a row.
  panel.row(8).onOpen(panel.row(8).index);
  panel.wait();
  panel.wait();
  panel.row(5).onOpen(panel.row(5).index);
  expect(panel.opened).toEqual([102]);
  panel.laidOut();
  panel.wait();
  expect(panel.ids()).toHaveLength(167);
  expect(panel.row(99)).toMatchObject({ index: 99, selected: true });
  // It has not been moved: the list itself holds the place.
  expect(mockMoves).toEqual([]);
  expect(panel.list().maintainVisibleContentPosition).toEqual({ minIndexForVisible: 0 });
});

test('at the end of a work it fills the window, and is seen once it has gone down to the open chapter', () => {
  const panel = open(167, 167);
  expect(panel.ids()).toHaveLength(Math.ceil(800 / 52));
  expect(panel.seen()).toBe(false);
  mockMeasured = false;
  panel.laidOut();
  expect(panel.seen()).toBe(false);
  mockMeasured = true;
  act(() => jest.advanceTimersByTime(30));
  expect(mockMoves.at(-1)).toEqual([167, false]);
  expect(panel.seen()).toBe(true);
  panel.wait();
  expect(panel.ids()).toHaveLength(167);
});

test('a short work is there at once, whole', () => {
  const panel = open(8, 7);
  expect(panel.ids()).toHaveLength(8);
  expect(panel.seen()).toBe(true);
  panel.laidOut();
  panel.wait();
  expect(mockMoves).toEqual([]);
  // Sideways not all of it fits.
  mockHeight = 360;
  const low = open(8, 7);
  expect(low.seen()).toBe(false);
  low.laidOut();
  expect(low.seen()).toBe(true);
  expect(mockMoves).toEqual([[7, false]]);
});

test('it follows when the text goes on to another chapter, but not while it is away', () => {
  const panel = open(167, 100);
  panel.laidOut();
  panel.wait();
  panel.show({ current: 100 });
  expect(mockMoves).toEqual([[101, true]]);
  panel.show({ current: 101, shown: false });
  expect(mockMoves).toHaveLength(1);
  panel.show({ current: 101, shown: true });
  expect(mockMoves.at(-1)).toEqual([102, true]);
});

test('back to a chapter before the ones it began with, while it was away: it gets the others first', () => {
  const panel = open(167, 100, { shown: false });
  panel.show({ current: 90, shown: true });
  expect(mockMoves).toEqual([]);
  expect(panel.ids()).toHaveLength(167);
  expect(panel.seen()).toBe(false);
  panel.laidOut();
  expect(mockMoves).toEqual([[91, false]]);
  expect(panel.seen()).toBe(true);
});
