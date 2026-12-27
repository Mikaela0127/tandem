// What holds the chapters of a work in place while the part above them grows.
import React from 'react';
import { act, create } from 'react-test-renderer';
import ChapterScroll from '../../main/components/WorkScreen/ChapterScroll';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({ ScrollView: 'ScrollView' }));

// The children of the scroll view: the work, the heading of the chapters, the chapters.
const WORK = 0;
const HEADING = 1;
const onScroll = jest.fn();
let tree;
const view = () => tree.root.findByType('ScrollView');
const held = () => view().props.maintainVisibleContentPosition?.minIndexForVisible;
const scrollTo = y => {
  const event = { nativeEvent: { contentOffset: { y } } };
  act(() => view().props.onScroll(event));
  return event;
};
const show = (props, top = 330) =>
  act(() => {
    const scroll = <ChapterScroll from={{ current: top }} onScroll={onScroll} {...props} />;
    if (tree) tree.update(scroll);
    else tree = create(scroll);
  });
beforeEach(() => {
  jest.clearAllMocks();
  tree = undefined;
});

test('the header grows downwards until its summary is out of sight, then the chapters stay', () => {
  show();
  expect(held()).toBe(WORK);
  scrollTo(330);
  expect(held()).toBe(WORK);
  scrollTo(331);
  expect(held()).toBe(HEADING);
  scrollTo(-40);
  expect(held()).toBe(WORK);
});

test('a header that is not measured yet grows downwards', () => {
  show({}, Infinity);
  scrollTo(5000);
  expect(held()).toBe(WORK);
});

test('with nothing above the chapters there is nothing to hold', () => {
  show({ alone: true });
  scrollTo(900);
  expect(held()).toBeUndefined();
});

test('the list hears of every scroll, and gives the rest', () => {
  // By which it scrolls the view itself.
  const ref = jest.fn();
  const given = { style: 'its style', scrollEventThrottle: 100, refreshControl: 'its refresh', ref };
  show(given);
  const event = scrollTo(12);
  expect(onScroll.mock.calls).toEqual([[event]]);
  expect(view().props).toMatchObject(given);
  expect(view().props).not.toHaveProperty('from');
});
