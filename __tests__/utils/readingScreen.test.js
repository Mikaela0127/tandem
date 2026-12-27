// The screen while reading: it stays on, and has the brightness that was chosen for it.
import React from 'react';
import { act, create } from 'react-test-renderer';

global.IS_REACT_ACT_ENVIRONMENT = true;

const TEN_MINUTES = 10 * 60 * 1000;
let mockPlatform;
let mockSystem;
let mockModule;
let mockAppState;
let mockState;
jest.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return mockState;
    },
    addEventListener: (event, tell) => {
      const listener = { event, tell };
      mockAppState.add(listener);
      return { remove: () => mockAppState.delete(listener) };
    },
  },
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
  NativeModules: {
    get ReadingScreen() {
      return mockModule;
    },
  },
  get Platform() {
    return mockPlatform;
  },
}));

// The module as it is on a device, with a store of its own.
const load = (platform, { without = false } = {}) => {
  mockPlatform = platform;
  mockModule = without ? undefined : { set: jest.fn(), look: jest.fn(async () => mockSystem), dressDialog: jest.fn() };
  let module;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    module = require('../../main/utils/readingScreen');
  });
  return module;
};
const ANDROID = { OS: 'android' };
const IPHONE = { OS: 'ios' };
const MAC = { OS: 'ios', isPad: true, isMacCatalyst: true };

let reader;
let touched;
const read = async ({ useReadingScreen }, { focused = true, keepOn = true } = {}) => {
  const Reader = props => {
    touched = useReadingScreen(props.focused, props.keepOn);
    return null;
  };
  await act(async () => { reader = create(<Reader focused={focused} keepOn={keepOn} />); });
  return changes => act(async () => reader.update(<Reader focused={focused} keepOn={keepOn} {...changes} />));
};
const happens = (name, state) =>
  act(async () => { mockAppState.forEach(({ event, tell }) => event === name && tell(state)); });
const appState = state => happens('change', state);
const wait = ms => act(async () => { jest.advanceTimersByTime(ms); });
const comeBack = async () => {
  await appState('active');
  await wait(300);
};
const last = () => mockModule.set.mock.calls.at(-1);
const shown = ({ useBrightness }) => {
  let value;
  const Slider = () => {
    value = useBrightness();
    return null;
  };
  act(() => { create(<Slider />); });
  return value;
};

beforeEach(() => {
  jest.useFakeTimers();
  mockSystem = { light: 0.5 };
  mockAppState = new Set();
  mockState = 'active';
  reader = null;
});
afterEach(() => {
  if (reader) act(() => reader.unmount());
  jest.useRealTimers();
});

describe('the screen', () => {
  test('stays on while the reader is open, and until it is left', async () => {
    const show = await read(load(ANDROID));
    expect(last()).toEqual([true, -1]);
    await show({ focused: false });
    expect(last()).toEqual([false, -1]);
    mockModule.set.mockClear();
    await wait(2 * TEN_MINUTES);
    await comeBack();
    touched();
    expect(mockModule.set).not.toHaveBeenCalled();
    await show({ focused: true });
    expect(last()).toEqual([true, -1]);
    act(() => reader.unmount());
    reader = null;
    expect(last()).toEqual([false, -1]);
    expect(mockAppState.size).toBe(0);
  });

  test('may go off ten minutes after the last touch, and stays on again from the next', async () => {
    await read(load(IPHONE));
    await wait(TEN_MINUTES - 1000);
    touched();
    await wait(TEN_MINUTES - 1000);
    expect(last()).toEqual([true, -1]);
    await wait(1000);
    expect(last()).toEqual([false, -1]);
    touched();
    expect(last()).toEqual([true, -1]);
    await wait(TEN_MINUTES);
    expect(last()).toEqual([false, -1]);
    // Coming back to the app is as good as a touch.
    await appState('background');
    expect(last()).toEqual([false, -1]);
    await comeBack();
    expect(last()).toEqual([true, -1]);
  });

  test('may go off while another app is used, which can be the other half of a split screen', async () => {
    const module = load(ANDROID);
    await read(module);
    act(() => module.setBrightness(0));
    await appState('background');
    expect(last()).toEqual([false, 0.01]);
    // The page has moved by itself. Up to Android 9 no timer runs here now, so nothing would end it.
    touched();
    expect(last()).toEqual([false, 0.01]);
    await comeBack();
    expect(last()).toEqual([true, 0.01]);
    // The same for a chapter that has come only after the other app was tapped.
    act(() => reader.unmount());
    mockState = 'background';
    await read(module);
    expect(last()).toEqual([false, 0.01]);
    await comeBack();
    expect(last()).toEqual([true, 0.01]);
  });

  test('goes off as always if the reader wants that', async () => {
    const show = await read(load(ANDROID), { keepOn: false });
    touched();
    await comeBack();
    expect(mockModule.set.mock.calls.every(([on]) => on === false)).toBe(true);
    await show({ keepOn: true });
    expect(last()).toEqual([true, -1]);
  });

  test('stays on on a Mac too, which keeps its brightness', async () => {
    const module = load(MAC);
    expect(module.HAS_BRIGHTNESS).toBe(false);
    act(() => module.setBrightness(0.3));
    await read(module);
    expect(last()).toEqual([true, -1]);
    expect(mockModule.look).not.toHaveBeenCalled();
  });
});

describe('the brightness', () => {
  test('is the one that was chosen, also in the next chapter or work, until it is the system’s again', async () => {
    const module = load(IPHONE);
    const show = await read(module);
    act(() => module.setBrightness(0.3));
    expect(last()).toEqual([true, 0.3]);
    await show({ focused: false });
    expect(last()).toEqual([false, -1]);
    act(() => reader.unmount());
    await read(module);
    expect(last()).toEqual([true, 0.3]);
    // Also once the screen may go off.
    await wait(TEN_MINUTES);
    expect(last()).toEqual([false, 0.3]);
    act(() => module.setBrightness(null));
    expect(last()).toEqual([false, -1]);
  });

  test('starts from where the system has it', async () => {
    const module = load(IPHONE);
    mockSystem = { light: 0.8 };
    await read(module);
    expect(shown(module)).toEqual({ own: null, system: 0.8 });
    act(() => module.moveBrightness(-0.05));
    act(() => module.moveBrightness(-0.05));
    expect(shown(module).own).toBeCloseTo(0.7);
    act(() => module.moveBrightness(1));
    expect(last()).toEqual([true, 1]);
    // Unknown: the slider stays where it was.
    mockSystem = { light: -1 };
    await act(async () => module.lookAtBrightness());
    expect(shown(module).system).toBe(0.8);
  });

  test('is looked at again after it can have been changed in Android’s notifications', async () => {
    const module = load(ANDROID);
    mockSystem = { light: 1 / 12, darkest: 0 };
    await read(module);
    expect(shown(module)).toEqual({ own: null, system: 0.5 });
    mockSystem = { light: 0, darkest: 0 };
    await happens('blur');
    expect(shown(module).system).toBe(0.5);
    await happens('focus');
    expect(shown(module)).toEqual({ own: null, system: 0 });
    // iOS knows no such event, and React Native complains there.
    await read(load(IPHONE));
    expect([...mockAppState].filter(({ event }) => event === 'focus')).toHaveLength(1);
  });

  test('is set anew when the app comes back to the front: iOS has put the old one back', async () => {
    const module = load(IPHONE);
    await read(module);
    act(() => module.setBrightness(0.2));
    mockModule.set.mockClear();
    await appState('inactive');
    expect(mockModule.set).not.toHaveBeenCalled();
    mockSystem = { light: 0.6, taken: false };
    await comeBack();
    expect(last()).toEqual([true, 0.2]);
    expect(shown(module)).toEqual({ own: 0.2, system: 0.6 });
  });

  test('stays the old one while the notifications are pulled down, with the app in front for a moment', async () => {
    const module = load(IPHONE);
    const show = await read(module);
    act(() => module.setBrightness(0.2));
    mockModule.set.mockClear();
    mockModule.look.mockClear();
    await appState('inactive');
    await appState('active');
    await wait(200);
    await appState('inactive');
    await wait(1000);
    expect(mockModule.look).not.toHaveBeenCalled();
    expect(mockModule.set).not.toHaveBeenCalled();
    await comeBack();
    expect(last()).toEqual([true, 0.2]);
    // Nor is anything asked for a reader that is left meanwhile.
    mockModule.look.mockClear();
    await appState('active');
    await show({ focused: false });
    await wait(1000);
    expect(mockModule.look).not.toHaveBeenCalled();
    expect(last()).toEqual([false, -1]);
  });

  test('is the system’s again after it was changed in the Control Centre', async () => {
    const module = load(IPHONE);
    await read(module);
    act(() => module.setBrightness(0.2));
    mockModule.set.mockClear();
    await appState('inactive');
    mockSystem = { light: 0.4, taken: true };
    await comeBack();
    expect(mockModule.set.mock.calls.every(([, light]) => light === -1)).toBe(true);
    expect(shown(module)).toEqual({ own: null, system: 0.4 });
  });

  test('nothing is set by a reader that was left while the app asked', async () => {
    const module = load(IPHONE);
    const show = await read(module);
    act(() => module.setBrightness(0.2));
    let answer;
    mockModule.look.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
    await comeBack();
    await show({ focused: false });
    await act(async () => answer({ light: 0.5 }));
    expect(last()).toEqual([false, -1]);
  });

  test('goes by the curve of Android’s own slider there', async () => {
    const module = load(ANDROID);
    await read(module);
    const light = place => {
      act(() => module.setBrightness(place));
      return last()[1];
    };
    expect(light(0)).toBeCloseTo(0.01);
    // Half of the way is a twelfth of the light, on top of the least there is.
    expect(light(0.5)).toBeCloseTo(0.01 + 0.99 / 12);
    expect(light(1)).toBeCloseTo(1);
    // And back: the slider stands where that light is.
    for (const place of [0, 0.1, 0.3, 0.5, 0.51, 0.8, 1]) {
      mockSystem = { light: light(place) };
      // eslint-disable-next-line no-await-in-loop
      await act(async () => module.lookAtBrightness());
      expect(shown(module).system).toBeCloseTo(place);
    }
    mockSystem = { light: 0 };
    await act(async () => module.lookAtBrightness());
    expect(shown(module).system).toBe(0);
  });

  test('begins on Android with the darkest that the device allows', async () => {
    mockSystem = { light: 0.035, darkest: 0.035 };
    const module = load(ANDROID);
    await read(module);
    expect(shown(module).system).toBe(0);
    act(() => module.setBrightness(0));
    expect(last()[1]).toBeCloseTo(0.035);
    act(() => module.setBrightness(1));
    expect(last()[1]).toBeCloseTo(1);
    // Not every device says it.
    mockSystem = { light: 0.5, darkest: -1 };
    await act(async () => module.lookAtBrightness());
    act(() => module.setBrightness(0));
    expect(last()[1]).toBeCloseTo(0.035);
  });
});

test('without the native module the reader works as before', async () => {
  const module = load(ANDROID, { without: true });
  expect(module.HAS_BRIGHTNESS).toBe(false);
  await read(module);
  touched();
  await act(async () => module.lookAtBrightness());
  await comeBack();
});

test("Android's buttons go by the page of a dialog, where the app is drawn under them", () => {
  const buttons = (platform, name) => {
    load(platform).dressDialog({ name });
    return mockModule.dressDialog.mock.calls;
  };
  expect(buttons({ OS: 'android', Version: 36 }, 'light')).toEqual([[true]]);
  expect(buttons({ OS: 'android', Version: 36 }, 'black')).toEqual([[false]]);
  expect(buttons({ OS: 'android', Version: 34 }, 'black')).toEqual([]);
  expect(buttons(IPHONE, 'black')).toEqual([]);
});
