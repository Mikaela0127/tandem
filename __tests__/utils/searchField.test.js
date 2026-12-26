// The search field of the top bar: only an Android tablet tells a focus that nobody asked for.
const load = (os, isPad, screen, focusByKeys) => {
  let events;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Dimensions: { get: () => screen },
      NativeModules: { TabletInput: { focusByKeys } },
      NativeEventEmitter: class {},
      Platform: { OS: os, isPad, Version: 36, select: options => options.default },
    }));
    events = require('../../main/utils/searchField').searchFieldEvents;
  });
  return events;
};
afterEach(() => jest.dontMock('react-native'));

const TABLET = { width: 1280, height: 800 };
const PHONE = { width: 411, height: 914 };

test.each([
  ['an Android phone', 'android', undefined, PHONE],
  ['an iPhone', 'ios', false, PHONE],
  ['an iPad', 'ios', true, TABLET],
])('%s: the focus opens the search, typing only keeps the text', (_, os, isPad, screen) => {
  const [setTerm, open, focusByKeys] = [jest.fn(), jest.fn(), jest.fn(() => true)];
  const events = load(os, isPad, screen, focusByKeys)(setTerm, open, 'tea');
  expect(Object.keys(events)).toEqual(['onFocus', 'onChangeText']);
  events.onFocus();
  expect(open).toHaveBeenCalledTimes(1);
  // The search starts with the words on show.
  expect(setTerm.mock.calls).toEqual([['tea']]);
  events.onChangeText('winter');
  expect(setTerm).toHaveBeenLastCalledWith('winter');
  expect(open).toHaveBeenCalledTimes(1);
  expect(focusByKeys).not.toHaveBeenCalled();
});

test('an Android tablet: a finger, a click and typing open the search, a focus from the system does not', () => {
  const [setTerm, open, focusByKeys] = [jest.fn(), jest.fn(), jest.fn(() => true)];
  const events = load('android', undefined, TABLET, focusByKeys)(setTerm, open, 'tea');
  events.onFocus();
  expect([setTerm.mock.calls, open.mock.calls]).toEqual([[], []]);
  events.onPress();
  expect(setTerm).toHaveBeenLastCalledWith('tea');
  expect(open).toHaveBeenCalledTimes(1);
  events.onChangeText('winter');
  expect(setTerm).toHaveBeenLastCalledWith('winter');
  expect(open).toHaveBeenCalledTimes(2);
  focusByKeys.mockReturnValue(false);
  events.onFocus();
  expect(setTerm).toHaveBeenLastCalledWith('tea');
  expect(open).toHaveBeenCalledTimes(3);
});
