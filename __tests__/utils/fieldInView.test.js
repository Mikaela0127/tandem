import React from 'react';
import renderer, { act } from 'react-test-renderer';

let mockTablet = true;
jest.mock('../../main/utils/tablet', () => ({
  get IS_ANDROID_TABLET() {
    return mockTablet;
  },
}));

const { useFieldInView } = require('../../main/utils/fieldInView');

const layout = (y, height) => ({ nativeEvent: { layout: { x: 0, y, width: 400, height } } });

const use = () => {
  let hook;
  const Dialog = () => {
    hook = useFieldInView();
    return null;
  };
  act(() => {
    renderer.create(<Dialog />);
  });
  return hook;
};

afterEach(() => {
  mockTablet = true;
});

test('the keyboard of an Android tablet leaves the whole field to see', () => {
  const { scroll, field } = use();
  const scrollTo = jest.fn();
  scroll.ref.current = { scrollTo };
  scroll.onLayout(layout(0, 460));
  ['title', 'match', 'replace'].forEach((name, i) => field(name).onLayout(layout(150 + i * 80, 44)));
  field('title').onFocus();
  field('replace').onFocus();
  // Everything fits: nothing moves.
  expect(scrollTo.mock.calls.map(([{ y }]) => y)).toEqual([0, 0]);

  // Too low for a moment, then as high as the keyboard allows.
  scroll.onLayout(layout(0, 60));
  scroll.onLayout(layout(0, 224));
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 310 + 44 + 16 - 224, animated: false });
  field('match').onFocus();
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 230 + 44 + 16 - 224, animated: false });

  // The keyboard is gone: the dialog is whole again. The same height again moves nothing.
  scroll.onLayout(layout(0, 460));
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false });
  scrollTo.mockClear();
  scroll.onLayout(layout(0, 460));
  expect(scrollTo).not.toHaveBeenCalled();
});

test('elsewhere a dialog scrolls as before', () => {
  mockTablet = false;
  const { scroll, field } = use();
  expect([scroll, field('title')]).toEqual([null, null]);
});
