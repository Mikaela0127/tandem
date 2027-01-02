// The Updates page: what it shows when a tap on a notification leads there once more.
import React from 'react';
import { act, create } from 'react-test-renderer';
import UpdateScreen from '../../main/screens/Update';
import { run } from '../../main/web/updater';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockHeard = {};
jest.mock('react-native', () => ({
  DeviceEventEmitter: {
    addListener: (name, run) => {
      mockHeard[name] = run;
      return { remove: () => delete mockHeard[name] };
    },
  },
  Dimensions: { get: () => ({ width: 390 }), addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { getFontScale: () => 1 },
  Platform: { OS: 'ios', select: options => options.ios },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, values) => [key, ...Object.values(values ?? {})].join(' ') }),
}));
const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ push: mockPush }) }));
jest.mock('../../main/components/Update/UpdateBookCard', () => 'Card');
jest.mock('../../main/components/app/SidebarButton', () => 'SidebarButton');
jest.mock('../../main/components/common/DayGroup', () => ({ children }) => children);
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 390, useOwnTitle: () => false }));
jest.mock('../../main/utils/wideLayout', () => ({ usePageSides: () => null, useWideLayout: () => ({ columns: 1 }) }));
jest.mock('../../main/web/updater', () => ({ run: jest.fn() }));
let mockLastCheck = null;
jest.mock('../../main/storage/jsonSettings', () => ({ getJsonSettings: async () => ({ lastCheck: mockLastCheck }) }));

test('reads its list again and shows it from the top, also while a check goes on', async () => {
  let rows = [];
  const found = chapterNumber => (rows = [...rows, { id: chapterNumber, workId: '5', chapterNumber, date: chapterNumber }]);
  const updateDAO = { getAll: async () => [...rows] };
  const page = newsTaps => <UpdateScreen currentTheme={{}} updateDAO={updateDAO} newsTaps={newsTaps} />;
  let tree;
  let lists = 0;
  const createNodeMock = ({ type }) => {
    if (type === 'ScrollView') lists += 1;
    return {};
  };
  const cards = () => tree.root.findAllByType('Card').map(({ props }) => props.update.chapterNumber);
  const button = () => tree.root.findByProps({ accessibilityLabel: 'screen_work_refresh' }).props;

  found(3);
  await act(async () => {
    tree = create(page(0), { createNodeMock });
  });
  expect(cards()).toEqual([3]);
  expect(lists).toBe(1);

  let finish;
  run.mockReturnValue(new Promise(resolve => (finish = resolve)));
  await act(async () => void button().onPress());
  found(4);
  await act(async () => tree.update(page(1)));
  expect(cards()).toEqual([4, 3]);
  expect(lists).toBe(2);
  expect(button().accessibilityState).toEqual({ busy: true });

  found(5);
  await act(async () => finish());
  expect(cards()).toEqual([5, 4, 3]);
  expect(button().accessibilityState).toEqual({ busy: false });
  act(() => tree.unmount());
});

test('says when the library was last checked, not when that last found something', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const updateDAO = { getAll: async () => [{ id: 1, workId: '5', chapterNumber: 1, date: Date.now() - 12 * DAY }] };
  let tree;
  await act(async () => {
    tree = create(<UpdateScreen currentTheme={{}} updateDAO={updateDAO} />, { createNodeMock: () => ({}) });
  });
  const said = () =>
    tree.root.findAllByType('Text').map(({ props }) => String(props.children)).filter(text => text.startsWith('screen_update_last'));
  expect(said()).toEqual([]);
  run.mockImplementation(async () => { mockLastCheck = Date.now(); });
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'screen_work_refresh' }).props.onPress());
  expect(said()).toEqual(['screen_update_last_updated screen_update_time_now']);
  act(() => tree.unmount());
});

// The only chapter of a work, whose second one an update has just found.
test('an entry whose chapter gets another id leads to that one', async () => {
  const entry = chapterID => ({ id: 1, workId: '5', chapterID, chapterNumber: 1, date: 1 });
  const updateDAO = { getAll: jest.fn(async () => [entry(-5)]) };
  let tree;
  await act(async () => {
    tree = create(<UpdateScreen currentTheme={{}} updateDAO={updateDAO} />, { createNodeMock: () => ({}) });
  });
  const shown = () => tree.root.findByType('Card').props.update.chapterID;
  expect(shown()).toBe(-5);
  updateDAO.getAll.mockImplementation(async () => [entry(51)]);
  // Another work of several chapters is read all the time.
  await act(async () => mockHeard.chapters_named({ workId: 6 }));
  expect(updateDAO.getAll).toHaveBeenCalledTimes(1);
  await act(async () => mockHeard.chapters_named({ workId: 5 }));
  expect(shown()).toBe(51);
  // Now it has no entry left that waits for this.
  expect(mockHeard.chapters_named).toBeUndefined();
  act(() => tree.unmount());
});

// Its number is from the day of the check, and the author can have moved chapters since.
test.each([
  ['a chapter with an id', 71, { url: 'https://archiveofourown.org/works/5/chapters/71' }],
  ["one that AO3's index did not have yet", '5_3', { loadChapter: 2 }],
  ['the only chapter of a work', -5, { loadChapter: 2 }],
])('an entry opens its chapter: %s', async (_, chapterID, opens) => {
  const updateDAO = { getAll: async () => [{ id: 1, workId: '5', chapterID, chapterNumber: 3, date: 1 }] };
  const workDAO = { get: async () => ({ id: '5', chapters: [] }) };
  let tree;
  await act(async () => {
    tree = create(<UpdateScreen currentTheme={{}} updateDAO={updateDAO} workDAO={workDAO} />, { createNodeMock: () => ({}) });
  });
  mockPush.mockClear();
  await act(async () => tree.root.findByType('Card').props.onPress());
  expect(mockPush.mock.calls).toEqual([['Work', expect.objectContaining({ workId: '5', ...opens })]]);
  const { url, loadChapter } = mockPush.mock.calls[0][1];
  expect({ url, loadChapter }).toEqual({ url: undefined, loadChapter: undefined, ...opens });
  act(() => tree.unmount());
});
