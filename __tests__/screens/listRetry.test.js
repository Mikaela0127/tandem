// Bookmarks, Read later and an author's works: a list that loads on the second try takes the error away,
// and one goes on as long as AO3 has more.
import React from 'react';
import { act, create } from 'react-test-renderer';
import BookmarksScreen from '../../main/screens/more/BookmarksScreen';
import ReadLaterScreen from '../../main/screens/more/ReadLaterScreen';
import UserWorkScreen from '../../main/screens/more/UserWorkScreen';
import { fetchBookmarks } from '../../main/web/other/bookmarks';
import { fetchMarkedLater } from '../../main/web/other/markedLater';
import { fetchUserWorks } from '../../main/web/user/userWorks';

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
jest.mock('../../main/web/user/userWorks', () => ({ fetchUserWorks: jest.fn() }));
jest.mock('../../main/components/Library/BookCard', () => 'BookCard');
jest.mock('../../main/components/Library/WorkList', () => 'WorkList');
jest.mock('../../main/components/History/Spinner', () => 'LoadingSpinner');
jest.mock('../../main/components/History/Empty', () => 'EmptyState');

const LISTS = [
  ['Bookmarks', BookmarksScreen, fetchBookmarks],
  ['Read later', ReadLaterScreen, fetchMarkedLater],
  ["An author's works", UserWorkScreen, fetchUserWorks],
];
const retryIn = root =>
  root.findAllByType('TouchableOpacity').find(button => button.findAllByProps({ children: 'general_retry' }).length);

test.each(LISTS)('%s: Retry shows the list once it loads', async (_name, Screen, fetchList) => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchList.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ works: [{ id: '7' }], hasMore: false });
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  expect(tree.root.findAllByProps({ children: 'offline' }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByType('EmptyState')).toHaveLength(0);
  await act(async () => retryIn(tree.root).props.onPress());
  expect(tree.root.findAllByProps({ children: 'offline' })).toHaveLength(0);
  expect(tree.root.findByType('WorkList').props.data).toEqual([{ id: '7' }]);
  act(() => tree.unmount());
  quiet.mockRestore();
});

test.each(LISTS)('%s: an error of the network is told in the language of the app, without the address', async (_name, Screen, fetchList) => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  const late = 'Request timed out: GET https://archiveofourown.org/users/someone/works?page=1';
  fetchList.mockRejectedValueOnce(Object.assign(new Error(late), { name: 'TimeoutError' }));
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  const texts = JSON.stringify(tree.toJSON());
  expect(texts).toContain('ao3_no_answer');
  expect(texts).not.toMatch(/timed out|someone/);
  act(() => tree.unmount());
  quiet.mockRestore();
});

test.each(LISTS)('%s: drawn anew, for another theme say, the list is not read anew', async (_name, Screen, fetchList) => {
  fetchList.mockReset();
  fetchList.mockResolvedValue({ works: [{ id: '7' }], hasMore: false });
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  await act(async () => tree.update(<Screen route={{ params: { currentTheme: { textColor: 'red' } } }} />));
  expect(fetchList).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

test.each(LISTS)('%s: one request that fails takes nothing away, and the next page can be asked for again', async (_name, Screen, fetchList) => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  fetchList.mockReset();
  fetchList
    .mockResolvedValueOnce({ works: [{ id: '1' }], hasMore: true })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ works: [{ id: '2' }], hasMore: false });
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  const list = () => tree.root.findByType('WorkList').props;
  const ids = () => list().data.map(({ id }) => id);
  const foot = () => {
    let under;
    act(() => { under = create(list().ListFooterComponent()); });
    return under;
  };
  // Not asked again by every movement of the list.
  for (let i = 0; i < 3; i += 1) await act(async () => list().onEndReached());
  expect(ids()).toEqual(['1']);
  expect(fetchList).toHaveBeenCalledTimes(2);
  const failed = foot();
  expect(JSON.stringify(failed.toJSON())).toContain('offline');
  await act(async () => retryIn(failed.root).props.onPress());
  expect(ids()).toEqual(['1', '2']);
  expect(foot().toJSON()).toBeNull();
  expect(fetchList.mock.calls.map(([page]) => page)).toEqual([1, 2, 2]);
  act(() => tree.unmount());
  quiet.mockRestore();
});

test.each(LISTS)('%s: a card knows the day of the last update and the formatted summary', async (_name, Screen, fetchList) => {
  const work = { id: '7', title: 'Tea', updated: Date.UTC(2021, 2, 3), descriptionHTML: '<p>Two cups.</p>' };
  fetchList.mockReset();
  fetchList.mockResolvedValueOnce({ works: [work], hasMore: false });
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  const card = tree.root.findByType('WorkList').props.renderItem({ item: work, index: 0 });
  expect(card.props.book).toMatchObject(work);
  act(() => tree.unmount());
});

test.each(LISTS)('%s: go on while there are more, and stop then', async (_name, Screen, fetchList) => {
  fetchList.mockReset();
  // Entries that are no works fill a page as well: how many came does not say.
  for (const [id, hasMore] of [['1', true], ['2', true], ['3', false]]) fetchList.mockResolvedValueOnce({ works: [{ id }], hasMore });
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  const list = () => tree.root.findByType('WorkList').props;
  for (let i = 0; i < 4; i += 1) await act(async () => list().onEndReached());
  expect(list().data.map(({ id }) => id)).toEqual(['1', '2', '3']);
  expect(fetchList.mock.calls.map(([page]) => page)).toEqual([1, 2, 3]);
  act(() => tree.unmount());
});

test.each(LISTS)('%s: read anew while the next page is on its way loses no page', async (_name, Screen, fetchList) => {
  const answers = [];
  fetchList.mockReset();
  fetchList.mockImplementation(() => new Promise(resolve => { answers.push(resolve); }));
  const answer = (which, id) => act(async () => answers[which]({ works: [{ id }], hasMore: true }));
  let tree;
  await act(async () => { tree = create(<Screen route={{ params: { currentTheme: {} } }} />); });
  const list = () => tree.root.findByType('WorkList').props;
  await answer(0, '1');
  await act(async () => { list().onEndReached(); });
  await act(async () => { list().refreshControl.props.onRefresh(); });
  await answer(2, 'new 1');
  // The page of the old list comes last, and the new one goes on meanwhile.
  await act(async () => { list().onEndReached(); });
  await answer(1, 'old 2');
  expect(list().data.map(({ id }) => id)).toEqual(['new 1']);
  await act(async () => { list().onEndReached(); });
  await answer(3, 'new 2');
  await act(async () => { list().onEndReached(); });
  await answer(4, 'new 3');
  expect(list().data.map(({ id }) => id)).toEqual(['new 1', 'new 2', 'new 3']);
  expect(fetchList.mock.calls.map(([page]) => page)).toEqual([1, 2, 1, 2, 3]);
  act(() => tree.unmount());
});
