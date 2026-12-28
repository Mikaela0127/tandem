// The dialog behind a long press on a work card, with the chooser of the categories that a phone
// draws in it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import QuickActionsModal from '../../main/components/Library/QuickActionsModal';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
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
let mockLoad;
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: () => new Promise(resolve => { mockLoad = () => resolve(JSON.stringify(['Default'])); }),
}));
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/web/other/markedLater', () => ({ markForLater: jest.fn() }));
jest.mock('../../main/web/other/bookmarks', () => ({ bookmark: jest.fn() }));
jest.mock('../../main/web/other/bookmarkVisibility', () => ({ askBookmarkVisibility: jest.fn() }));
jest.mock('../../main/storage/dao/WorkDAO', () => ({ normalizeWorkData: work => work }));

test('it opens before the categories are loaded, and "Add" waits for them', async () => {
  const libraryDAO = { isInLibrary: async () => false, add: jest.fn(async () => {}) };
  const workDAO = { get: async () => ({ id: '7' }) };
  let dialog;
  await act(async () => {
    dialog = create(
      <QuickActionsModal isOpen onClose={() => {}} work={{ id: '7', title: 'A Title' }} theme={{}} libraryDAO={libraryDAO} workDAO={workDAO} />,
    );
  });
  const [, chooser] = dialog.root.findAllByType('Modal');
  expect(chooser.props.visible).toBe(false);

  const button = dialog.root
    .findAllByType('TouchableOpacity')
    .find(b => b.findAllByProps({ children: 'component_quick_actions_button_library_add' }).length);
  await act(async () => button.props.onPress());
  expect(libraryDAO.add).not.toHaveBeenCalled();
  await act(async () => mockLoad());
  expect(libraryDAO.add.mock.calls).toEqual([['7', 'Default']]);
  act(() => dialog.unmount());
});
