// A work leaves the library only when the reader agrees.
import { Alert, Platform } from 'react-native';
import { confirmRemoval } from '../../main/components/WorkScreen/confirmRemoval';

jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'ios' } }));

test.each([
  ['the Remove button', (buttons) => buttons.find(b => b.style === 'destructive').onPress(), true],
  ['the Cancel button', (buttons) => buttons.find(b => b.style === 'cancel').onPress(), false],
  ['a tap outside (Android)', (_, options) => options.onDismiss(), false],
])('answers %s', async (_, answer, removed) => {
  Alert.alert.mockClear();
  const asked = confirmRemoval(key => key);
  const [, , buttons, options] = Alert.alert.mock.calls[0];
  answer(buttons, options);
  expect(await asked).toBe(removed);
});

test('does not wait for an alert that the desktop version cannot show', async () => {
  Alert.alert.mockClear();
  Platform.OS = 'web';
  expect(await confirmRemoval(key => key)).toBe(true);
  expect(Alert.alert).not.toHaveBeenCalled();
});
