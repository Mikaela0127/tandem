// Showing a notification: who is asked for it, and that the work it tells of never waits or fails.
const step = { id: 'a', android: { ongoing: true } };
const result = { id: 'b', android: {} };

let mockSystem;
let notifee;
let notify;
beforeEach(() => {
  jest.resetModules();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  notifee = { displayNotification: jest.fn(async () => {}), requestPermission: jest.fn(async () => {}) };
  jest.doMock('react-native', () => ({ Platform: { OS: mockSystem } }));
  jest.doMock('react-native-notify-kit', () => ({ __esModule: true, default: notifee }));
});
afterEach(() => jest.restoreAllMocks());
const on = system => {
  mockSystem = system;
  ({ notify } = require('../../main/utils/notify'));
};
const shown = () => notifee.displayNotification.mock.calls.map(([{ id }]) => id);

test('Android shows every one, and was asked at the start of the app', async () => {
  on('android');
  await notify(step);
  await notify(result);
  expect(shown()).toEqual(['a', 'b']);
  expect(notifee.requestPermission).not.toHaveBeenCalled();
});

test('iOS asks once, does not wait for the answer to go on, and shows what came of it after that', async () => {
  let answer;
  notifee.requestPermission.mockReturnValue(new Promise(resolve => (answer = resolve)));
  on('ios');
  expect(notifee.requestPermission).not.toHaveBeenCalled();
  await notify(step);
  await notify(step);
  const told = notify(result);
  await null;
  expect(shown()).toEqual([]);
  answer();
  await told;
  expect(shown()).toEqual(['b']);
  expect(notifee.requestPermission).toHaveBeenCalledTimes(1);
});

test.each(['ios', 'android'])('a notification that may not be shown is no failure (%s)', async system => {
  notifee.displayNotification.mockRejectedValue(new Error('Source is not authorized.'));
  notifee.requestPermission.mockRejectedValue(new Error('No answer'));
  on(system);
  await expect(notify(step)).resolves.toBeUndefined();
  await expect(notify(result)).resolves.toBeUndefined();
});
