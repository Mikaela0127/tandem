// Whether something has just come up on the screen, or gone.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useJustChanged, useSettled } from '../../main/utils/justChanged';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('at first, and after each change, for a moment', () => {
  jest.useFakeTimers();
  let just;
  const View = ({ shown }) => {
    just = useJustChanged(shown);
    return null;
  };
  const wait = ms => jest.advanceTimersByTime(ms);
  let view;
  act(() => { view = create(<View />); });
  const show = shown => act(() => view.update(<View shown={shown} />));
  const first = just;
  expect(just()).toBe(true);
  wait(399);
  expect(just()).toBe(true);
  wait(1);
  expect(just()).toBe(false);
  show('list');
  expect(just()).toBe(true);
  wait(300);
  show('list');
  wait(100);
  expect(just()).toBe(false);
  show(undefined);
  expect(just()).toBe(true);
  // Always the same function: rows and handlers can keep it.
  expect(just).toBe(first);
});

test('settled is what has stayed for that moment, and what is there at first', () => {
  jest.useFakeTimers();
  let settled;
  const View = ({ shown }) => {
    settled = useSettled(shown);
    return null;
  };
  const wait = ms => act(() => { jest.advanceTimersByTime(ms); });
  let view;
  act(() => { view = create(<View shown="nothing" />); });
  const show = shown => act(() => view.update(<View shown={shown} />));
  expect(settled).toBe(true);
  show('bars');
  expect(settled).toBe(false);
  wait(300);
  show('list');
  wait(399);
  expect(settled).toBe(false);
  wait(1);
  expect(settled).toBe(true);
  // Nothing is left to do after it has gone.
  show('bars');
  act(() => view.unmount());
  expect(jest.getTimerCount()).toBe(0);
});
