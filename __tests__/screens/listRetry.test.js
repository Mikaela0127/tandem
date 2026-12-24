// Bookmarks and Read later: a list that loads on the second try takes the error away.
import React from 'react';
import { act, create } from 'react-test-renderer';
import BookmarksScreen from '../../main/screens/more/BookmarksScreen';
import ReadLaterScreen from '../../main/screens/more/ReadLaterScreen';
import { fetchBookmarks } from '../../main/web/other/bookmarks';
import { fetchMarkedLater } from '../../main/web/other/markedLater';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Linking: {},
  Platform: { OS: 'ios', select: options => options.default },
  RefreshControl: 'RefreshControl',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../../main/components/common/BackButton', () => 'BackButton');
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('react-native-inappbrowser-reborn', () => ({}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn(async () => 'someone') }));
jest.mock('../../main/web/other/bookmarks', () => ({ fetchBookmarks: jest.fn() }));
jest.mock('../../main/web/other/markedLater', () => ({ fetchMarkedLater: jest.fn() }));
jest.mock('../../main/components/Library/BookCard', () => 'BookCard');
jest.mock('../../main/components/Library/WorkList', () => 'WorkList');
jest.mock('../../main/components/History/Spinner', () => 'LoadingSpinner');
jest.mock('../../main/components/History/Empty', () => 'EmptyState');

test.each([
  ['Bookmarks', BookmarksScreen, fetchBookmarks],
  ['Read later', ReadLaterScreen, fetchMarkedLater],
])('%s: Retry shows the list once it loads', async (_name, Screen, fetchList) => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchList.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ id: '7' }]);
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  expect(tree.root.findAllByProps({ children: 'offline' }).length).toBeGreaterThan(0);
  const retry = tree.root
    .findAllByType('TouchableOpacity')
    .find(button => button.findAllByProps({ children: 'general_retry' }).length);
  await act(async () => retry.props.onPress());
  expect(tree.root.findAllByProps({ children: 'offline' })).toHaveLength(0);
  expect(tree.root.findByType('WorkList').props.data).toEqual([{ id: '7' }]);
  act(() => tree.unmount());
  quiet.mockRestore();
});
