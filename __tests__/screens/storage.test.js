// Messages of the storage screen stay clear of the Back arrow at its top.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert, NativeModules, Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { keepLocalCopy, pick, saveDocuments } from '@react-native-documents/picker';
import Toast from 'react-native-toast-message';
import StorageScreen from '../../main/screens/more/StorageScreen';
import { backupNeedsSaveDialog, exportBackup, importBackup } from '../../main/storage/Backups';
import { clearUnusedCache } from '../../main/storage/Database';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockMac = false;
let mockPad = false;
jest.mock('../../main/utils/tablet', () => ({
  ...jest.requireActual('../../main/utils/tablet'),
  get IS_MAC() { return mockMac; },
  get IS_IPAD() { return mockPad; },
}));
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  NativeModules: { TabletInput: { savePanel: jest.fn() } },
  Platform: { OS: 'ios', select: options => options.default },
  ScrollView: 'ScrollView',
  Share: {},
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-fs', () => ({
  CachesDirectoryPath: '/app/Library/Caches',
  DocumentDirectoryPath: '/app/Documents',
  readDir: jest.fn(async () => []),
  mkdir: jest.fn(async () => {}),
  unlink: jest.fn(async () => {}),
  copyFile: jest.fn(async () => {}),
  exists: jest.fn(async () => true),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, { count } = {}) => (count === undefined ? key : `${key} ${count}`) }),
}));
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
jest.mock('@react-native-documents/picker', () => ({
  types: {},
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: error => error instanceof Error && 'code' in error,
  saveDocuments: jest.fn(),
  pick: jest.fn(),
  keepLocalCopy: jest.fn(),
}));
jest.mock('../../main/web/requestManager', () => jest.fn());
jest.mock('../../main/downloads/Downloader', () => ({ countDownloads: async () => ({ chapterCount: 0 }) }));
jest.mock('../../main/storage/Database', () => ({ clearUnusedCache: jest.fn() }));
jest.mock('../../main/storage/Backups', () => ({
  backupNeedsSaveDialog: jest.fn(),
  exportBackup: jest.fn(),
  importBackup: jest.fn(),
  OLD_FILES_NAME: 'old-files',
  PICKED_COPY_NAME: 'restore.zip',
}));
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

test('clearing the unused cache says what goes, and deletes only after the answer', async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  clearUnusedCache.mockResolvedValue(2);
  const databaseObj = {};
  let tree;
  await act(async () => {
    tree = create(<StorageScreen route={{ params: { currentTheme: {}, databaseObj } }} />);
  });
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'screen_storage_button_clear_unused_cache' }).length);
  await act(async () => button.props.onPress());
  expect(clearUnusedCache).not.toHaveBeenCalled();
  const [[title, message, choices]] = Alert.alert.mock.calls;
  expect([title, message]).toEqual(['screen_storage_button_clear_unused_cache', 'screen_storage_msg_clear_unused_cache']);
  expect(choices.find(({ style }) => style === 'cancel').onPress).toBeUndefined();
  await act(async () => choices.find(({ style }) => style === 'destructive').onPress());
  expect(clearUnusedCache.mock.calls).toEqual([[databaseObj]]);
  expect(Toast.show.mock.calls).toEqual([
    [expect.objectContaining({ type: 'success', text2: 'screen_storage_button_clear_unused_cache_success_2 2' })],
  ]);
  act(() => tree.unmount());
  console.log.mockRestore();
});

describe('importing a backup', () => {
  let tree;
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    pick.mockResolvedValue([{ uri: 'content://cloud/17', name: 'Tandem-backup-17.zip' }]);
    await act(async () => {
      tree = create(<StorageScreen route={{ params: { currentTheme: {} } }} />);
    });
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
    console.log.mockRestore();
  });
  const importIt = async () => {
    const button = tree.root
      .findAllByType('TouchableOpacity')
      .find(b => b.findAllByProps({ children: 'screen_storage_button_import_backup' }).length);
    await act(async () => button.props.onPress());
    await act(async () => Alert.alert.mock.calls[0][2].find(choice => choice.style !== 'cancel').onPress());
  };

  test('reads a copy of the picked file and deletes it, also when the import fails', async () => {
    keepLocalCopy.mockResolvedValue([{ status: 'success', localUri: 'file:///cache/a%20b/restore.zip' }]);
    importBackup.mockRejectedValue(new Error('damaged'));
    await importIt();
    expect(keepLocalCopy.mock.calls[0][0].files[0].uri).toBe('content://cloud/17');
    expect(importBackup).toHaveBeenCalledWith('/cache/a b/restore.zip');
    expect(RNFS.unlink).toHaveBeenCalledWith('/cache/a b');
    expect(Toast.show.mock.calls[0][0].text1).toBe('screen_storage_button_import_backup_err_1');
  });

  test('says so when the file cannot be copied', async () => {
    keepLocalCopy.mockResolvedValue([{ status: 'error', copyError: 'no space' }]);
    await importIt();
    expect(importBackup).not.toHaveBeenCalled();
    expect(Toast.show.mock.calls[0][0].text1).toBe('screen_storage_button_import_backup_err_1');
  });
});

describe('creating a backup on Android', () => {
  const FILE = '/data/user/0/app.example/cache/Tandem-backup-17.zip';
  const SUCCESS = 'screen_storage_button_create_backup_success_1';
  const FAILURE = 'screen_storage_button_create_backup_err_1';
  let tree;

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    Platform.OS = 'android';
    backupNeedsSaveDialog.mockReturnValue(true);
    exportBackup.mockResolvedValue(FILE);
    await act(async () => {
      tree = create(<StorageScreen route={{ params: { currentTheme: {} } }} />);
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    Platform.OS = 'ios';
    console.log.mockRestore();
  });

  const createBackup = () => {
    const button = tree.root
      .findAllByType('TouchableOpacity')
      .find(b => b.findAllByProps({ children: 'screen_storage_button_create_backup' }).length);
    // Not awaited: a test may hold the copy open.
    return act(async () => {
      button.props.onPress();
    });
  };

  test('Android 10 and older: saved where the reader chooses, then the temporary file goes', async () => {
    let finishCopy;
    saveDocuments.mockReturnValue(new Promise(resolve => { finishCopy = resolve; }));
    await createBackup();
    expect(saveDocuments).toHaveBeenCalledWith({
      sourceUris: [`file://${FILE}`],
      mimeType: 'application/zip',
      fileName: 'Tandem-backup-17.zip',
      copy: true,
    });
    // Nothing is said or deleted while the copy still runs.
    expect(Toast.show).not.toHaveBeenCalled();
    expect(RNFS.unlink).not.toHaveBeenCalled();

    await act(async () => finishCopy([{ uri: 'content://x', name: 'Tandem-backup-17.zip', error: null }]));
    expect(Toast.show).toHaveBeenCalledTimes(1);
    expect(Toast.show.mock.calls[0][0]).toMatchObject({ type: 'success', text1: SUCCESS });
    // The usual second line names the Download folder.
    expect(Toast.show.mock.calls[0][0].text2).toBeUndefined();
    expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
  });

  test('closing the save dialog says nothing and deletes the temporary file', async () => {
    saveDocuments.mockRejectedValue(Object.assign(new Error('canceled'), { code: 'OPERATION_CANCELED' }));
    await createBackup();
    expect(saveDocuments).toHaveBeenCalledTimes(1);
    expect(Toast.show).not.toHaveBeenCalled();
    expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
  });

  test.each([
    ['reported on the file', () => saveDocuments.mockResolvedValue([{ uri: 'content://x', name: null, error: 'No data' }])],
    ['thrown', () => saveDocuments.mockRejectedValue(Object.assign(new Error('No space'), { code: 'EUNSPECIFIED' }))],
  ])('a copy error %s is a failure and deletes the temporary file', async (_, fail) => {
    fail();
    await createBackup();
    expect(Toast.show).toHaveBeenCalledTimes(1);
    expect(Toast.show.mock.calls[0][0]).toMatchObject({ type: 'error', text1: FAILURE });
    expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
  });

  describe('Android 10, where the picker leaves the end of a larger file it writes over', () => {
    beforeEach(() => {
      Platform.Version = 29;
      saveDocuments.mockResolvedValue([{ uri: 'content://x', name: 'Tandem-backup-17.zip', error: null }]);
    });
    afterEach(() => {
      delete Platform.Version;
      RNFS.copyFile.mockImplementation(async () => {});
    });

    test('the file is written whole before anything is said or deleted', async () => {
      let finish;
      RNFS.copyFile.mockReturnValue(new Promise(resolve => { finish = resolve; }));
      await createBackup();
      expect(RNFS.copyFile).toHaveBeenCalledWith(FILE, 'content://x');
      expect(Toast.show).not.toHaveBeenCalled();
      expect(RNFS.unlink).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(Toast.show.mock.calls[0][0]).toMatchObject({ type: 'success', text1: SUCCESS });
      expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
    });

    test.each([
      ['a place that cannot be written that way keeps the copy of the picker', 'ENOENT', 'success'],
      ['a write that breaks off is a failure', 'EUNSPECIFIED', 'error'],
      ['a temporary file that is gone is a failure', 'ENOENT', 'error', false],
    ])('%s', async (_, code, type, exists = true) => {
      RNFS.exists.mockResolvedValue(exists);
      RNFS.copyFile.mockRejectedValue(Object.assign(new Error('x'), { code }));
      await createBackup();
      expect(Toast.show.mock.calls.map(([toast]) => toast.type)).toEqual([type]);
      expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
    });
  });

  describe('a Mac', () => {
    const { savePanel } = NativeModules.TabletInput;
    beforeEach(() => {
      Platform.OS = 'ios';
      mockMac = true;
    });
    afterEach(() => { mockMac = false; });

    test('its save panel, not the share menu', async () => {
      savePanel.mockResolvedValue(true);
      await createBackup();
      expect(savePanel.mock.calls).toEqual([[FILE]]);
      expect(Toast.show.mock.calls).toEqual([[expect.objectContaining({ type: 'success', text1: SUCCESS })]]);
      expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
    });

    test('a full disk is a failure, and the next try works', async () => {
      savePanel.mockRejectedValueOnce(new Error('No space'));
      await createBackup();
      expect(Toast.show.mock.calls).toEqual([[expect.objectContaining({ type: 'error', text1: FAILURE })]]);
      expect(RNFS.unlink).toHaveBeenCalledWith(FILE);
      savePanel.mockResolvedValue(true);
      await createBackup();
      expect(Toast.show.mock.calls[1][0]).toMatchObject({ type: 'success', text1: SUCCESS });
    });
  });

  test('Android 11 and later: no dialog, the message names the Download folder, the file stays', async () => {
    backupNeedsSaveDialog.mockReturnValue(false);
    await createBackup();
    expect(saveDocuments).not.toHaveBeenCalled();
    expect(RNFS.unlink).not.toHaveBeenCalled();
    expect(Toast.show.mock.calls[0][0]).toMatchObject({
      type: 'success',
      text1: SUCCESS,
      text2: 'screen_storage_button_create_backup_success_2',
    });
  });
});

// v0.1.2 to v0.1.7 left them there on iPhone and iPad, beside the app's own things.
describe('works saved as files that stayed inside the app', () => {
  const inDocuments = (name, isFile = true) => ({
    name,
    path: `/app/Documents/${name}`,
    isFile: () => isFile,
  });
  const OTHERS = [inDocuments('CO3', false), inDocuments('CO3-Database-Export.db'), inDocuments('A folder.epub', false)];
  const WORKS = [inDocuments('Ilse’s map #7, 50 % 星星.epub'), inDocuments('Tide tables.html')];
  const COUNT = 'screen_storage_msg_old_files';
  let tree;

  const open = async files => {
    RNFS.readDir.mockResolvedValue([...OTHERS, ...files]);
    await act(async () => {
      tree = create(<StorageScreen route={{ params: { currentTheme: {} } }} />);
    });
  };
  const shown = text => tree.root.findAll(node => node.type === 'Text' && node.props.children === text).length === 1;
  const button = () =>
    tree.root
      .findAllByType('TouchableOpacity')
      .find(b => b.findAllByProps({ children: 'screen_storage_button_old_files' }).length);
  // Not awaited: a test may hold the dialog open.
  const press = () => act(async () => { button().props.onPress(); });
  const deleted = () => RNFS.unlink.mock.calls.flat().filter(path => path.startsWith('/app/Documents'));
  const folder = () => decodeURIComponent(new URL(saveDocuments.mock.calls[0][0].sourceUris[0]).pathname);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    act(() => tree.unmount());
    mockPad = false;
    RNFS.readDir.mockResolvedValue([]);
    console.log.mockRestore();
  });

  test.each([
    ['iPhone', false],
    ['iPad', true],
  ])('%s: copies of them, and of nothing else, are saved in one folder; then the app deletes its own', async (device, isPad) => {
    mockPad = isPad;
    let answer;
    saveDocuments.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    await open(WORKS);
    expect(shown(`${COUNT} 2`)).toBe(true);
    await press();
    expect(saveDocuments.mock.calls).toEqual([[expect.objectContaining({ sourceUris: [expect.anything()], copy: true })]]);
    expect(folder()).toMatch(new RegExp(`^/app/Library/Caches/old-files/Tandem ${device} \\d{4}-\\d\\d-\\d\\d$`));
    expect(RNFS.mkdir.mock.calls).toEqual([[folder()]]);
    expect(RNFS.copyFile.mock.calls).toEqual(WORKS.map(({ name, path }) => [path, `${folder()}/${name}`]));
    expect(RNFS.unlink).not.toHaveBeenCalled();

    RNFS.readDir.mockResolvedValue(OTHERS);
    await act(async () => answer([{ uri: 'file:///x', error: null }]));
    expect(deleted()).toEqual(WORKS.map(({ path }) => path));
    expect(RNFS.unlink).toHaveBeenLastCalledWith('/app/Library/Caches/old-files');
    expect(Toast.show.mock.calls).toEqual([
      [expect.objectContaining({ type: 'success', text1: 'screen_storage_button_old_files_success' })],
    ]);
    expect(button()).toBeUndefined();
  });

  const noSpace = code => Object.assign(new Error('No space'), { code });
  const FAILURE = [
    [expect.objectContaining({ type: 'error', text1: 'screen_storage_button_old_files_err', text2: 'No space' })],
  ];
  test.each([
    ['closing the dialog says nothing', () => saveDocuments.mockRejectedValue(noSpace('OPERATION_CANCELED')), []],
    ['a folder that cannot be saved is a failure', () => saveDocuments.mockResolvedValue([{ error: 'No space' }]), FAILURE],
    ['a file that cannot be copied is a failure', () => RNFS.copyFile.mockRejectedValueOnce(noSpace('EUNSPECIFIED')), FAILURE],
  ])('%s, and the app keeps every one of them, but not the copies', async (_, answer, toasts) => {
    await open(WORKS);
    answer();
    await press();
    expect(Toast.show.mock.calls).toEqual(toasts);
    expect(deleted()).toEqual([]);
    expect(RNFS.unlink).toHaveBeenLastCalledWith('/app/Library/Caches/old-files');
    expect(shown(`${COUNT} 2`)).toBe(true);
  });

  test('nothing is said of them while there are none', async () => {
    await open([]);
    expect(RNFS.readDir.mock.calls).toEqual([['/app/Documents']]);
    expect(button()).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).not.toContain(COUNT);
  });

  test.each([
    ['Android', () => { Platform.OS = 'android'; }],
    ['a Mac', () => { mockMac = true; }],
  ])('%s: they are not looked for', async (_, isOne) => {
    isOne();
    try {
      await open(WORKS);
      expect(RNFS.readDir).not.toHaveBeenCalled();
      expect(button()).toBeUndefined();
    } finally {
      Platform.OS = 'ios';
      mockMac = false;
    }
  });
});
