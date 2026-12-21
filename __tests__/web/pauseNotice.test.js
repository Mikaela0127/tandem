// One pause notice for requests refused together; none again for a pause already told.
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));
import Toast from 'react-native-toast-message';
import { noticeUnlessShown, showPauseNotice } from '../../main/web/pauseNotice';

test('notices within two seconds are shown once; a pause already told is not told again', () => {
  const now = jest.spyOn(Date, 'now');
  now.mockReturnValue(1_000_000);
  showPauseNotice(1_060_000);
  noticeUnlessShown({ retryAt: 1_060_000 });
  expect(Toast.show).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_003_000);
  noticeUnlessShown({ retryAt: 1_060_000, startedPause: true });
  expect(Toast.show).toHaveBeenCalledTimes(1);
  noticeUnlessShown({ retryAt: 1_060_000 });
  expect(Toast.show).toHaveBeenCalledTimes(2);
  now.mockRestore();
});
