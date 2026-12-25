// The keys on Android: a tablet has them as the iPad does, a phone asks for none at all.
import React from 'react';
import { act, create } from 'react-test-renderer';

const TABLET = { width: 1280, height: 800 };
const PHONE = { width: 411, height: 914 };

let mockNative;
let mockListeners;
let tree;
const load = (screen, read) => {
  let loaded;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => ({
      Dimensions: { get: () => screen },
      Modal: 'Modal',
      NativeModules: { TabletInput: mockNative },
      NativeEventEmitter: class {
        addListener(name, listener) {
          mockListeners[name] = listener;
          return { remove() {} };
        }
      },
      Platform: { OS: 'android', Version: 36, select: options => options.default },
      StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    }));
    loaded = read();
  });
  return loaded;
};
const keyCommands = () => require('../../main/utils/keyCommands');
const show = element => act(() => (tree = create(element)));

beforeEach(() => {
  mockListeners = {};
  mockNative = { setKeys: jest.fn(), focusByKeys: jest.fn(() => true), guardDialogs: jest.fn() };
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = undefined;
  jest.dontMock('react-native');
});

test('a tablet names its keys and runs them; a phone does neither', () => {
  for (const [screen, times] of [[TABLET, 1], [PHONE, 0]]) {
    const run = jest.fn();
    mockListeners = {};
    mockNative.setKeys.mockClear();
    const { useKeyCommands } = load(screen, keyCommands);
    const App = () => useKeyCommands([{ input: 'f', command: true, title: 'Search', run }]) ?? null;
    show(<App />);
    expect(mockNative.setKeys).toHaveBeenCalledTimes(times);
    mockListeners.keyCommand?.({ id: 'command+f' });
    expect(run).toHaveBeenCalledTimes(times);
    mockListeners.keyCommand?.({ id: 'command+f', held: true });
    expect(run.mock.calls).toEqual(times ? [[undefined], [true]] : []);
    act(() => tree.unmount());
    tree = undefined;
  }
});

test('only on a tablet can the focus come unasked', () => {
  expect(load(TABLET, keyCommands).focusByKeys()).toBe(true);
  mockNative.focusByKeys.mockReturnValue(false);
  expect(load(TABLET, keyCommands).focusByKeys()).toBe(false);
  mockNative.focusByKeys.mockReturnValue(true);
  expect(load(PHONE, keyCommands).focusByKeys()).toBe(false);
});

test('a dialog that has come up is guarded on a tablet, and its own onShow still runs', () => {
  for (const [screen, times] of [[TABLET, 1], [PHONE, 0]]) {
    mockNative.guardDialogs.mockClear();
    const onShow = jest.fn();
    const AppModal = load(screen, () => require('../../main/components/common/AppModal').default);
    show(<AppModal visible onRequestClose={() => {}} onShow={onShow} />);
    act(() => tree.root.findByType('Modal').props.onShow('event'));
    expect(mockNative.guardDialogs).toHaveBeenCalledTimes(times);
    expect(onShow).toHaveBeenCalledWith('event');
    act(() => tree.unmount());
    tree = undefined;
  }
});
