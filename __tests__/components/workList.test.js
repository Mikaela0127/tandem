// Work cards in rows on an iPad: every work once, in order, with the place kept.
import React from 'react';
import { act, create } from 'react-test-renderer';

let mockWindow;
let mockListeners;
let mockList;
const load = platform => {
  let WorkList;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => {
      const FlatList = React.forwardRef((props, ref) => {
        React.useImperativeHandle(ref, () => mockList);
        return React.createElement('FlatList', props);
      });
      return {
        Dimensions: {
          get: () => mockWindow,
          addEventListener: (_name, listener) => {
            mockListeners.add(listener);
            return { remove: () => mockListeners.delete(listener) };
          },
        },
        FlatList,
        PixelRatio: { getFontScale: () => 1 },
        Platform: platform,
        StyleSheet: { create: styles => styles },
        View: 'View',
      };
    });
    jest.doMock('../../main/components/Library/CardDialogs', () => ({ CardDialogsHost: ({ children }) => children }));
    WorkList = require('../../main/components/Library/WorkList').default;
  });
  return WorkList;
};
beforeEach(() => {
  mockWindow = { width: 1376 };
  mockListeners = new Set();
  mockList = { scrollToIndex: jest.fn(), scrollToOffset: jest.fn() };
});
afterEach(() => {
  jest.dontMock('react');
  jest.dontMock('react-native');
});

const works = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}` }));
const render = (platform, props = {}, handle = {}) => {
  const WorkList = load(platform);
  let tree;
  const element = given => (
    <WorkList data={works} keyExtractor={item => item.id} renderItem={({ item, cardWidth }) => `${item.id}:${!!cardWidth}`} {...given} />
  );
  act(() => {
    tree = create(element(props));
  });
  handle.update = given => act(() => tree.update(element({ ...props, ...given })));
  return () => tree.root.findByType('FlatList').props;
};
const resize = width =>
  act(() => {
    mockWindow = { width };
    mockListeners.forEach(listener => listener());
  });
const IPAD = { OS: 'ios', isPad: true };

test('a phone gets the plain list', () => {
  const list = render({ OS: 'ios', isPad: false }, { besideWidth: 0 });
  expect(list().data).toBe(works);
  expect(list()).not.toHaveProperty('besideWidth');
});

test('every work once, in order, whatever the number of columns', () => {
  const list = render(IPAD);
  for (const [width, columns] of [[1376, 3], [834, 2], [500, 1], [1376, 3]]) {
    resize(width);
    expect(list().data[0]).toHaveLength(columns);
    expect(list().data.flat()).toEqual(works);
    const keys = list().data.map((row, i) => list().keyExtractor(row, i));
    expect(new Set(keys).size).toBe(keys.length);
  }
});

test('a lone card is laid out by the width of the list, not by its content', () => {
  const list = render(IPAD);
  const row = () => list().renderItem({ item: list().data[0], index: 0 });
  expect(row().props.style).toMatchObject({ flexDirection: 'row' });
  resize(500);
  expect(row().props.style).toBeUndefined();
  expect(row().props.children[0].props.style).toBeUndefined();
});

test('what stands beside the list leaves it fewer columns', () => {
  expect(render(IPAD, { besideWidth: 360 })().data[0]).toHaveLength(2);
});

describe('the place', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const settle = () => act(() => jest.advanceTimersByTime(2000));
  const lastIndex = () => mockList.scrollToIndex.mock.lastCall[0].index;

  test('the first work on show stays on show', () => {
    const list = render(IPAD);
    list().onViewableItemsChanged({ viewableItems: [{ index: 5 }, { index: 6 }] }); // works 15 to 20
    resize(834);
    expect(lastIndex()).toBe(7);
    // What the list reports while it is put back is not a new place.
    list().onViewableItemsChanged({ viewableItems: [{ index: 6 }] });
    settle();
    resize(500);
    expect(lastIndex()).toBe(15);
    settle();
    list().onViewableItemsChanged({ viewableItems: [{ index: 8 }] });
    resize(834);
    expect(lastIndex()).toBe(4);
  });

  test('at the top it stays at the top, header and all', () => {
    const list = render(IPAD);
    list().onViewableItemsChanged({ viewableItems: [{ index: 0 }] });
    resize(834);
    settle();
    expect(mockList.scrollToIndex).not.toHaveBeenCalled();
  });

  test('a place not laid out yet is tried again, but not for ever', () => {
    const list = render(IPAD);
    list().onViewableItemsChanged({ viewableItems: [{ index: 5 }] });
    mockList.scrollToIndex.mockImplementation(({ index }) => list().onScrollToIndexFailed({ index, averageItemLength: 200 }));
    resize(500);
    expect(mockList.scrollToOffset).toHaveBeenCalledWith({ offset: 3000, animated: false });
    settle();
    const { length } = mockList.scrollToIndex.mock.calls;
    expect(length).toBeGreaterThan(1);
    settle();
    expect(mockList.scrollToIndex.mock.calls).toHaveLength(length);
  });

  test('fewer works than before: the last of them, and an empty list is left alone', () => {
    const tree = {};
    const list = render(IPAD, {}, tree);
    list().onViewableItemsChanged({ viewableItems: [{ index: 6 }] }); // works 18 to 20
    tree.update({ data: works.slice(0, 4) });
    resize(834);
    expect(lastIndex()).toBe(1);
    settle();
    mockList.scrollToIndex.mockClear();
    tree.update({ data: [] });
    resize(500);
    settle();
    expect(mockList.scrollToIndex).not.toHaveBeenCalled();
  });

  test('a finger on the list ends it', () => {
    const list = render(IPAD);
    list().onViewableItemsChanged({ viewableItems: [{ index: 5 }] });
    resize(500);
    list().onScrollBeginDrag();
    settle();
    expect(mockList.scrollToIndex).toHaveBeenCalledTimes(1);
  });
});
