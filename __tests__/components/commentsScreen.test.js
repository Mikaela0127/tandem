// The comments page: a failed load is an error with Retry, not "no comments".
import React from 'react';
import { act, create } from 'react-test-renderer';
import { CommentsScreen } from '../../main/components/Reader/commentsScreen';
import { fetchComments } from '../../main/web/worksScreen/fetchComments';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  FlatList: 'FlatList',
  Image: 'Image',
  Platform: { OS: 'ios', select: options => options.default },
  SafeAreaView: 'SafeAreaView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../main/web/worksScreen/fetchComments', () => ({ fetchComments: jest.fn() }));
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({ preferHtml: false }) }));
jest.mock('../../main/components/common/HtmlTextRenderer', () => 'HtmlTextRenderer');
jest.mock('../../main/components/Reader/CommentTranslation', () => ({
  CommentTranslation: 'CommentTranslation',
  stopTranslating: jest.fn(),
}));
jest.mock('../../main/components/Reader/ReaderPanel', () => ({ PanelHeader: 'PanelHeader' }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));

global.IS_REACT_ACT_ENVIRONMENT = true;

const page = (ids, last) => async setCannotNext => {
  setCannotNext(last);
  return ids.map(id => ({ id, children: [] }));
};
const offline = async () => {
  throw new Error('offline');
};
const pagesAsked = () => fetchComments.mock.calls.map(call => call[5]);

let tree;
const open = () => act(async () => { tree = create(<CommentsScreen currentTheme={{}} workOrChapterId={5} />); });
// The footer belongs to the list, which is not drawn here.
const footer = () => {
  let drawn;
  act(() => { drawn = create(<>{list().props.ListFooterComponent}</>); });
  return drawn.root;
};
const list = () => tree.root.findByType('FlatList');
const shows = (root, text) => root.findAll(node => node.type === 'Text' && node.props.children === text).length > 0;
const retryIn = root =>
  root.findAllByType('TouchableOpacity').find(button => shows(button, 'general_retry'));

beforeEach(() => fetchComments.mockReset());
afterEach(() => act(() => tree.unmount()));

test('"no comments" when AO3 has none', async () => {
  fetchComments.mockImplementationOnce(page([], true));
  await open();
  expect(shows(tree.root, 'component_comments_none')).toBe(true);
  expect(retryIn(tree.root)).toBeUndefined();
});

test('a comment keeps its paragraphs', async () => {
  const comment = { id: '1', author: 'someone', content: 'One.Two.', text: 'One.\n\nTwo.', children: [] };
  fetchComments.mockResolvedValueOnce([comment]);
  await open();
  let drawn;
  act(() => { drawn = create(list().props.renderItem({ item: comment })); });
  expect(shows(drawn.root, 'One.\n\nTwo.')).toBe(true);
});

test('a failed load says so, and Retry loads the comments', async () => {
  fetchComments.mockImplementationOnce(offline).mockImplementationOnce(page(['1'], true));
  await open();
  expect(shows(tree.root, 'component_comments_none')).toBe(false);
  expect(shows(tree.root, 'offline')).toBe(true);
  // Nothing is asked again before the reader does.
  expect(pagesAsked()).toEqual([1]);

  await act(async () => retryIn(tree.root).props.onPress());
  expect(pagesAsked()).toEqual([1, 1]);
  expect(list().props.data.map(comment => comment.id)).toEqual(['1']);
  expect(shows(footer(), 'component_comments_end')).toBe(true);
});

test('a failed load is told in the language of the app, without the address', async () => {
  const url = 'https://archiveofourown.org/comments/show_comments?chapter_id=5&page=1';
  const slow = Object.assign(new Error(`Request timed out: GET ${url}`), { name: 'TimeoutError' });
  const refused = Object.assign(new Error(`Request failed with status code 502 Bad Gateway: GET ${url}`), { response: { status: 502 } });
  fetchComments.mockRejectedValueOnce(slow).mockRejectedValueOnce(refused).mockRejectedValueOnce(new Error('No comment thread'));
  const message = () => tree.root.findAllByType('Text').map(text => text.props.children).slice(-3);
  await open();
  expect(message()).toEqual(['component_comments_error', 'ao3_no_answer', 'general_retry']);
  await act(async () => retryIn(tree.root).props.onPress());
  expect(message()).toEqual(['component_comments_error', 'screen_work_toast_download_failed_sub', 'general_retry']);
  await act(async () => retryIn(tree.root).props.onPress());
  expect(message()).toEqual(['translation_advice_unknown', 'No comment thread', 'general_retry']);
});

test('a further page that fails keeps the comments, and Retry asks for that page', async () => {
  fetchComments
    .mockImplementationOnce(page(['1'], false))
    .mockImplementationOnce(offline)
    .mockImplementationOnce(page(['2'], true));
  await open();
  await act(async () => list().props.onEndReached());
  expect(list().props.data.map(comment => comment.id)).toEqual(['1']);
  expect(shows(footer(), 'offline')).toBe(true);

  // The error makes the list longer, and its end is reached again.
  await act(async () => list().props.onEndReached());
  expect(pagesAsked()).toEqual([1, 2]);

  const retry = retryIn(footer());
  await act(async () => retry.props.onPress());
  expect(pagesAsked()).toEqual([1, 2, 2]);
  expect(list().props.data.map(comment => comment.id)).toEqual(['1', '2']);
  expect(shows(footer(), 'offline')).toBe(false);
});

test('the end reached twice while a page loads asks for it once', async () => {
  fetchComments.mockImplementationOnce(page(['1'], false)).mockImplementation(() => new Promise(() => {}));
  await open();
  await act(async () => list().props.onEndReached());
  await act(async () => list().props.onEndReached());
  expect(pagesAsked()).toEqual([1, 2]);
});
