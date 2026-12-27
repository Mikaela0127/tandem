// What the reader shows while fingers pull, swipe or pinch.
import React, { createRef } from 'react';
import { act, create } from 'react-test-renderer';
import GestureIndicator from '../../main/components/Reader/GestureIndicator';
import { themes } from '../../main/utils/themes';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { select: options => options.default },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
let mockTranslated = null;
jest.mock('../../main/components/WorkScreen/useChapterTitle', () => ({
  useCurrentTitles: titles => titles,
  useChapterTitle: (name, titles) => titles && mockTranslated,
}));

function open(props) {
  const ref = createRef();
  let tree;
  act(() => {
    tree = create(
      <GestureIndicator ref={ref} bottom={40} nextTitle="3. The Harbour" previousTitle="1. The Bench" theme={themes.light} {...props} />,
    );
  });
  const style = node => Object.assign({}, ...[node.props.style].flat(Infinity));
  return {
    show: what => act(() => ref.current.show(what)),
    empty: () => tree.toJSON() === null,
    texts: () => tree.root.findAllByType('Text').map(({ props: { children } }) => children),
    limits: () => tree.root.findAllByType('Text').map(({ props }) => props.maxFontSizeMultiplier),
    icon: () => tree.root.findByType('Icon').props.name,
    // How much of the ring is filled.
    ring: () => {
      const { strokeDasharray, strokeDashoffset } = tree.root.findAllByType('Circle')[1].props;
      return 1 - strokeDashoffset / strokeDasharray;
    },
    place: () => style(tree.root.findAllByType('View')[0]),
    touches: () => tree.root.findAllByType('View')[0].props.pointerEvents,
  };
}

test('nothing until the fingers do something, and after they have', () => {
  const { show, empty } = open();
  expect(empty()).toBe(true);
  show({ pull: 100 });
  expect(empty()).toBe(false);
  show(null);
  expect(empty()).toBe(true);
  // A finger that is back where it began.
  show({ pull: 0 });
  expect(empty()).toBe(true);
  show({ swipe: 0, next: true });
  expect(empty()).toBe(true);
});

test('a pull stands over the bar, and says when it is enough', () => {
  const { show, texts, limits, icon, ring, place, touches } = open({ bottom: 130 });
  show({ pull: 75 });
  expect(texts()).toEqual(['reader_pull_up_next']);
  expect(icon()).toBe('arrow-upward');
  expect(ring()).toBeCloseTo(0.5);
  expect(place()).toMatchObject({ bottom: 130, opacity: 1 });
  expect(touches()).toBe('none');
  show({ pull: 400 });
  expect(texts()).toEqual(['reader_release_next']);
  expect(ring()).toBe(1);
  // Very large text would leave the window.
  expect(limits()).toEqual([1.4]);
});

test('a swipe names the chapter, at the side that it comes from', () => {
  const { show, texts, icon, ring, place, touches } = open();
  show({ swipe: 24, next: true });
  expect(texts()).toEqual(['screen_work_next_chapter', '3. The Harbour']);
  expect(icon()).toBe('chevron-right');
  expect(ring()).toBeCloseTo(0.25);
  expect(place()).toMatchObject({ right: 6, opacity: 0.5 });
  expect(touches()).toBe('none');
  show({ swipe: 96, next: true });
  expect(texts()).toEqual(['reader_release_open', '3. The Harbour']);
  show({ swipe: 50, next: false });
  expect(texts()).toEqual(['reader_previous_chapter', '1. The Bench']);
  expect(icon()).toBe('chevron-left');
  expect(place().left).toBe(6);
});

test('the name is the translated one where the chapters have those', () => {
  mockTranslated = { shown: '3. 港口', original: 'The Harbour' };
  const { show, texts } = open({ titles: { language: 'en' } });
  show({ swipe: 96, next: true });
  expect(texts()[1]).toBe('3. 港口');
});

test('two fingers show the size of the text', () => {
  const { show, texts, place, touches } = open();
  show({ size: 1.3 });
  expect(texts()).toEqual(['130%']);
  expect(place()).toMatchObject({ position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' });
  expect(touches()).toBe('none');
});
