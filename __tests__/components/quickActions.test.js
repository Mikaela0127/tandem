// The dialog behind a long press on a work card asks before it removes the work.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import QuickActionsModal from '../../main/components/Library/QuickActionsModal';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { bookmark } from '../../main/web/other/bookmarks';
import { markForLater } from '../../main/web/other/markedLater';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: 'ios', select: options => options.default },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null }));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/components/WorkScreen/CategorySelectionModal', () => 'CategorySelectionModal');
jest.mock('../../main/web/other/markedLater', () => ({ markForLater: jest.fn() }));
jest.mock('../../main/web/other/bookmarks', () => ({ bookmark: jest.fn() }));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({ askBookmarkVisibility: async () => ({ isPrivate: true }) }));
jest.mock('../../main/storage/dao/WorkDAO', () => ({}));

const libraryDAO = { isInLibrary: async () => true, remove: jest.fn(async () => true) };
const onClose = jest.fn();
let tree;

beforeEach(async () => {
  jest.clearAllMocks();
  await act(async () => {
    tree = create(
      <QuickActionsModal isOpen onClose={onClose} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={libraryDAO} />,
    );
  });
  const button = tree.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_remove' }).length);
  await act(async () => button.props.onPress());
});
afterEach(() => act(() => tree.unmount()));

const answer = style =>
  act(async () => Alert.alert.mock.calls[0][2].find(button => button.style === style).onPress());

test('Cancel keeps the work and the dialog', async () => {
  expect(libraryDAO.remove).not.toHaveBeenCalled();
  await answer('cancel');
  expect(libraryDAO.remove).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test('Remove takes the work out and closes the dialog', async () => {
  await answer('destructive');
  expect(libraryDAO.remove).toHaveBeenCalledWith('7');
  expect(onClose).toHaveBeenCalled();
});

test.each([
  ['Bookmark', bookmark, 'component_quick_actions_button_bookmark', 'component_quick_actions_toast_bookmark_failed_title'],
  ['Mark for later', markForLater, 'component_quick_actions_button_mark_later', 'component_quick_actions_toast_mark_later_failed_title'],
])('%s says why it failed, but leaves the notice of a pause where it is', async (_name, request, label, title) => {
  const press = () =>
    act(async () =>
      tree.root
        .findAllByType('TouchableOpacity')
        .find(b => b.findAllByProps({ children: label }).length)
        .props.onPress(),
    );
  request.mockRejectedValueOnce(new Error('offline'));
  await press();
  expect(Toast.show.mock.calls).toEqual([[{ type: 'error', text1: title, text2: 'offline' }]]);
  request.mockRejectedValueOnce(new RateLimitedError(Date.now() + 60000));
  await press();
  expect(Toast.show).toHaveBeenCalledTimes(1);
});

test('at a place on an iPad it is a menu that chooses the category itself', async () => {
  const dao = { isInLibrary: async () => false, add: jest.fn(async () => true) };
  const works = { get: async () => ({ id: '7' }) };
  AsyncStorage.getItem = async () => JSON.stringify(['Default', 'Winter']);
  let menu;
  await act(async () => {
    menu = create(
      <QuickActionsModal isOpen onClose={onClose} anchorRef={{}} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={dao} workDAO={works} />,
    );
  });
  const press = label =>
    act(async () =>
      menu.root
        .findAllByType('TouchableOpacity')
        .find(b => b.findAllByProps({ children: label }).length)
        .props.onPress(),
    );
  expect(menu.root.findAllByType('Modal')).toHaveLength(0);
  await press('component_quick_actions_button_library_add');
  expect(dao.add).not.toHaveBeenCalled();
  await press('Winter');
  expect(dao.add).toHaveBeenCalledWith('7', 'Winter');
  expect(onClose).toHaveBeenCalled();
  act(() => menu.unmount());
});
