// The keys of a hardware keyboard: who gets one, and what UIKit is told.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useEscape, useKeyCommands } from '../../main/utils/keyCommands';

const mockSetKeys = jest.fn();
let mockListener;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', isPad: true },
  NativeModules: { TabletInput: { setKeys: keys => mockSetKeys(keys) } },
  NativeEventEmitter: class {
    addListener(name, listener) {
      if (name === 'keyCommand') mockListener = listener;
      return { remove() {} };
    }
  },
}));

const log = [];
const press = id => mockListener({ id });
const App = ({ children }) => {
  useKeyCommands([
    { input: '1', command: true, title: 'Library', run: () => log.push('library') },
    { input: 'f', command: true, title: 'Search', run: () => log.push('search') },
  ]);
  return children ?? null;
};
const Panel = ({ name, ...options }) => {
  useEscape(() => log.push(`close ${name}`), options);
  return null;
};

let tree;
const show = element => act(() => (tree ? tree.update(element) : (tree = create(element))));
beforeEach(() => {
  log.length = 0;
  mockSetKeys.mockClear();
});
afterEach(() => {
  act(() => tree.unmount());
  tree = undefined;
});

test('UIKit is told the keys once, with their titles', () => {
  show(<App />);
  expect(mockSetKeys).toHaveBeenLastCalledWith([
    { id: 'command+1', title: 'Library', input: '1', command: true, control: false, shift: false },
    { id: 'command+f', title: 'Search', input: 'f', command: true, control: false, shift: false },
  ]);
  mockSetKeys.mockClear();
  show(<App />);
  expect(mockSetKeys).not.toHaveBeenCalled();
  press('command+f');
  expect(log).toEqual(['search']);
});

test('Escape closes only what was opened last', () => {
  show(<App><Panel key="a" name="chapters" /></App>);
  show(<App>{[<Panel key="a" name="chapters" />, <Panel key="b" name="comments" />]}</App>);
  press('escape');
  expect(log).toEqual(['close comments']);
  show(<App>{[<Panel key="a" name="chapters" />, <Panel key="b" name="comments" active={false} />]}</App>);
  press('escape');
  expect(log).toEqual(['close comments', 'close chapters']);
});

test('the page under a dialog gets no keys, and has them again after it', () => {
  show(<App><Panel name="dialog" blocks /></App>);
  expect(mockSetKeys.mock.lastCall[0].map(key => key.id)).toEqual(['escape']);
  press('command+1');
  expect(log).toEqual([]);
  show(<App><Panel name="dialog" blocks active={false} /></App>);
  press('command+1');
  expect(log).toEqual(['library']);
});

test('a panel that comes back under an open dialog leaves Escape to the dialog', () => {
  const both = shown => (
    <App>{[<Panel key="a" name="chapters" active={shown} />, <Panel key="b" name="dialog" blocks />]}</App>
  );
  show(both(true));
  show(both(false));
  show(both(true));
  press('escape');
  expect(log).toEqual(['close dialog']);
});
