// The card of an update, over the real lists of the downloads.
import React from 'react';
import { act, create } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import UpdateBookCard from '../../main/components/Update/UpdateBookCard';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => {
  const heard = {};
  return {
    ActivityIndicator: 'ActivityIndicator',
    DeviceEventEmitter: {
      addListener: (name, run) => {
        (heard[name] ??= new Set()).add(run);
        return { remove: () => heard[name].delete(run) };
      },
      emit: (name, data) => [...(heard[name] ?? [])].forEach(run => run(data)),
    },
    Platform: { OS: 'android', select: options => options.android ?? options.default },
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
jest.mock('../../main/components/common/FourSquare', () => 'FourSquare');
const mockProcess = jest.fn();
jest.mock('../../main/downloads/DownloadManager', () => ({ processQueue: () => mockProcess() }));
jest.mock('../../main/downloads/Downloader', () => ({ isDownloaded: async () => false }));

const names = async key => JSON.parse((await AsyncStorage.getItem(key)) ?? '[]').map(({ chapterId }) => chapterId);
const lists = async () => [await names('downloadQueue'), await names('failedDownloads')];
const write = AsyncStorage.setItem.getMockImplementation();

let card;
const button = () => card.root.findAll(({ type, props }) => type === 'TouchableOpacity' && /ownload/.test(props.accessibilityLabel))[0].props;

const draw = chapterID =>
  act(async () => {
    card = create(
      <UpdateBookCard update={{ workId: '7', chapterID, chapterNumber: 1 }} workDAO={{ get: async () => ({ title: 'A' }) }} theme={{}} />,
    );
  });

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  AsyncStorage.setItem.mockImplementation(write);
  await AsyncStorage.clear();
  await AsyncStorage.setItem('failedDownloads', JSON.stringify([71, 72].map(chapterId => ({ workId: '7', chapterId, waits: true }))));
  await draw(71);
});
afterEach(() => {
  act(() => card.unmount());
  jest.restoreAllMocks();
});

// Around it lies the card, which opens the work.
test('a finger beside the arrow still meets it', () => {
  expect(button().hitSlop).toBe(12);
});

test('a chapter that is tried again is on one of the lists at any time', async () => {
  const states = [];
  AsyncStorage.setItem.mockImplementation(async (...given) => {
    await write(...given);
    states.push(await lists());
  });
  await act(async () => button().onPress());
  expect(states).toEqual([[[71], [71, 72]], [[71], [72]]]);
  expect(button().accessibilityLabel).toBe('Waiting to download');
  expect(mockProcess).toHaveBeenCalledTimes(1);
});

test('a tap that the phone has no room for changes nothing, and the next one can work', async () => {
  AsyncStorage.setItem.mockImplementation(async () => {
    throw new Error('database or disk is full');
  });
  await act(async () => button().onPress());
  expect(await lists()).toEqual([[], [71, 72]]);
  expect(button().accessibilityLabel).toBe('Download failed, try again');
});

// The library update makes one up when AO3 counts a chapter that its list does not have yet.
test('a chapter without an id of AO3 does not wait for ever', async () => {
  act(() => card.unmount());
  await draw('7_5');
  await act(async () => button().onPress());
  expect(button().accessibilityLabel).toBe('Download');
  expect(await lists()).toEqual([[], [71, 72]]);
});
