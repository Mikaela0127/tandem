// Messages of the storage screen stay clear of the Back arrow at its top.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import Toast from 'react-native-toast-message';
import StorageScreen from '../../main/screens/more/StorageScreen';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: options => options.default },
  ScrollView: 'ScrollView',
  Share: {},
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-fs', () => ({}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ bottom: 34 }),
}));
jest.mock('react-native-progress', () => ({ Bar: 'Bar' }));
jest.mock('react-native-device-info', () => ({
  getTotalDiskCapacity: async () => 2 ** 30,
  getFreeDiskStorage: async () => 2 ** 29,
}));
jest.mock('react-native-restart', () => ({}));
jest.mock('@react-native-documents/picker', () => ({ types: {}, errorCodes: {} }));
jest.mock('../../main/downloads/Downloader', () => ({ countDownloads: async () => ({ chapterCount: 0 }) }));
jest.mock('../../main/storage/Database', () => ({}));
jest.mock('../../main/storage/Backups', () => ({}));
jest.mock('../../main/app', () => ({
  AppContext: require('react').createContext({
    workDAO: { countWorks: async () => 0 },
    chapterDAO: { countChapters: async () => 0 },
  }),
}));

test('cancelling a backup import says so at the bottom', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  let tree;
  await act(async () => {
    tree = create(<StorageScreen route={{ params: { currentTheme: {} } }} />);
  });
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'screen_storage_button_import_backup' }).length);
  await act(async () => button.props.onPress());
  const cancel = Alert.alert.mock.calls[0][2].find(choice => choice.style === 'cancel');
  cancel.onPress();
  expect(Toast.show).toHaveBeenCalledTimes(1);
  const [message] = Toast.show.mock.calls[0];
  expect(message).toMatchObject({ text1: 'screen_storage_button_import_backup_cancel_1', position: 'bottom' });
  expect(message.bottomOffset).toBeGreaterThan(34);
  act(() => tree.unmount());
  jest.restoreAllMocks();
});
