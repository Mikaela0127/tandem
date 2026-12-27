import React from 'react';
import { act, create } from 'react-test-renderer';

global.IS_REACT_ACT_ENVIRONMENT = true;

// The module as the given device loads it, and `quit`, which says that the app is about to end.
const load = platform => {
  const listeners = {};
  const native = { saved: jest.fn(), hold: jest.fn() };
  let useBeforeQuit;
  let finishBeforeQuit;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    jest.doMock('react-native', () => ({
      Platform: platform,
      NativeModules: { TabletInput: native },
      NativeEventEmitter: class {
        addListener(name, listener) {
          listeners[name] = listener;
        }
      },
    }));
    ({ useBeforeQuit, finishBeforeQuit } = require('../../main/utils/beforeQuit'));
  });
  const Page = ({ save }) => {
    useBeforeQuit(save);
    return null;
  };
  const show = save => {
    let tree;
    act(() => {
      tree = create(<Page save={save} />);
    });
    return {
      update: next => act(() => tree.update(<Page save={next} />)),
      leave: () => act(() => tree.unmount()),
    };
  };
  return { native, show, quit: () => listeners.quit(), listeners, finishBeforeQuit };
};
beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  console.error.mockRestore();
  jest.dontMock('react-native');
  jest.dontMock('react');
});

const MAC = { OS: 'ios', isPad: true, isMacCatalyst: true };

test('the app ends only once everything is saved', async () => {
  const { native, show, quit } = load(MAC);
  let done;
  const save = jest.fn(() => new Promise(resolve => (done = resolve)));
  show(save);
  const quitting = quit();
  expect(save).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  expect(native.saved).not.toHaveBeenCalled();
  done();
  await quitting;
  expect(native.saved).toHaveBeenCalledTimes(1);
});

test('it saves what the latest drawing of a page says, and nothing of a page that is gone', async () => {
  const { native, show, quit } = load(MAC);
  const old = jest.fn();
  const latest = jest.fn();
  const gone = jest.fn();
  show(old).update(latest);
  show(gone).leave();
  await quit();
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect(gone).not.toHaveBeenCalled();
  expect(native.saved).toHaveBeenCalledTimes(1);
});

test.each([
  ['throws', () => { throw new Error('no page'); }],
  ['fails', async () => { throw new Error('no database'); }],
])('a save that %s does not hold up the end, or the others', async (_name, broken) => {
  const { native, show, quit } = load(MAC);
  const other = jest.fn();
  show(broken);
  show(other);
  await quit();
  expect(other).toHaveBeenCalledTimes(1);
  expect(native.saved).toHaveBeenCalledTimes(1);
});

test('an iPad does not listen for it', () => {
  expect(load({ OS: 'ios', isPad: true, isMacCatalyst: false }).listeners).toEqual({});
});

test.each([
  ['is done', async () => 'signed-out'],
  ['has failed', async () => { throw new Error('keychain'); }],
])('the app is held open until a task %s', async (_name, task) => {
  const { native, finishBeforeQuit } = load(MAC);
  let done;
  const running = finishBeforeQuit(() => new Promise(resolve => (done = resolve)).then(task));
  expect(native.hold.mock.calls).toEqual([[true]]);
  done();
  // The caller gets what the task gives.
  const [mine, its] = await Promise.allSettled([running, task()]);
  expect(mine).toEqual(its);
  expect(native.hold.mock.calls).toEqual([[true], [false]]);
});

test('of two tasks the later one ends it, whichever that is', async () => {
  const { native, finishBeforeQuit } = load(MAC);
  const done = [];
  const start = () => finishBeforeQuit(() => new Promise(resolve => done.push(resolve)));
  const tasks = [start(), start()];
  done[1]();
  await tasks[1];
  expect(native.hold.mock.calls).toEqual([[true]]);
  done[0]();
  await tasks[0];
  expect(native.hold.mock.calls).toEqual([[true], [false]]);
  // And again for one that comes after them.
  const next = start();
  expect(native.hold.mock.calls).toEqual([[true], [false], [true]]);
  done[2]();
  await next;
  expect(native.hold.mock.calls).toEqual([[true], [false], [true], [false]]);
});

test('an iPad runs a task as it is', async () => {
  const { native, finishBeforeQuit } = load({ OS: 'ios', isPad: true, isMacCatalyst: false });
  await expect(finishBeforeQuit(async () => 'signed-out')).resolves.toBe('signed-out');
  expect(native.hold).not.toHaveBeenCalled();
});
