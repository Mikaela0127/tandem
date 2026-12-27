// What the reader is told before the reading history is cleared.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import HistoryScreen from '../../main/screens/History';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockStrings;
let mockAgain; // the tab's second tap
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  DeviceEventEmitter: { addListener: (_name, listener) => { mockAgain = listener; return { remove: () => {} }; } },
  Platform: { select: options => options.default },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => mockStrings[key] }) }));
const mockPush = jest.fn();
let mockInFront = true;
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => mockInFront, useNavigation: () => ({ push: mockPush }) }));
jest.mock('../../main/components/app/SidebarButton', () => 'SidebarButton');
jest.mock('../../main/components/History/CalendarModal', () => 'CalendarModal');
jest.mock('../../main/components/History/Empty', () => 'EmptyState');
jest.mock('../../main/components/History/List', () => 'HistoryList');
jest.mock('../../main/components/History/Spinner', () => 'LoadingSpinner');
jest.mock('../../main/utils/keptPlace', () => ({ useKeptPlace: () => ({ wrap: page => page }) }));
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 360 }));
jest.mock('../../main/utils/tablet', () => ({ IS_TABLET: false }));
jest.mock('../../main/utils/wideLayout', () => ({ usePageSides: () => null }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1 }));

test.each([
  ['en', 'reading progress'],
  ['fr', 'progression'],
  ['ja', '読書の進み具合'],
  ['ko', '읽기 진행 상황'],
  ['zh-Hans', '阅读进度'],
  ['zh-Hant', '閱讀進度'],
])('%s: clearing the history asks first, and names the reading progress and the statistics, which stay', async (language, progress) => {
  mockStrings = require(`../../languages/${language}.json`);
  Alert.alert.mockClear();
  const historyDAO = {
    deleteAll: jest.fn(async () => {}),
    getPaginatedHistory: async () => [{ id: 1, workId: '7' }],
    getReadingDates: async () => [],
    getTotalHistoryCount: async () => 1,
  };
  let tree;
  await act(async () => {
    tree = create(<HistoryScreen currentTheme={{}} historyDAO={historyDAO} workDAO={{ get: async () => null }} />);
  });
  const clear = tree.root
    .findAllByType('TouchableOpacity')
    .find(button => button.findAllByProps({ children: mockStrings.component_history_header_clear_history }).length);
  act(() => clear.props.onPress());
  const [[, question, choices]] = Alert.alert.mock.calls;
  expect(question).toContain(progress);
  expect(question.toLowerCase()).toContain(mockStrings.screen_stats_title.toLowerCase());
  expect(historyDAO.deleteAll).not.toHaveBeenCalled();
  await act(async () => choices.find(({ style }) => style === 'destructive').onPress());
  expect(historyDAO.deleteAll).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

test('back from a work the page shows what was read there, as far as it was open, without a wait', async () => {
  mockStrings = require('../../languages/en.json');
  let entries = Array.from({ length: 45 }, (_, i) => ({ id: 45 - i, workId: `${45 - i}`, chapter: 3, chapterEnd: 3 }));
  const historyDAO = {
    getPaginatedHistory: jest.fn(async (limit, offset) => entries.slice(offset, offset + limit)),
    getReadingDates: async () => [],
    getTotalHistoryCount: async () => entries.length,
  };
  const workDAO = { get: async () => null };
  const page = () => <HistoryScreen currentTheme={{}} historyDAO={historyDAO} workDAO={workDAO} />;
  let tree;
  await act(async () => { tree = create(page()); });
  const shown = () => tree.root.findByType('HistoryList').props.history.map(({ id }) => id);
  const scrollDown = () => act(async () => tree.root.findByType('ScrollView').props.onScroll({
    nativeEvent: { layoutMeasurement: { height: 600 }, contentOffset: { y: 1400 }, contentSize: { height: 2000 } },
  }));
  await scrollDown();
  expect(shown()).toHaveLength(40);

  // Work 9 is opened, and read back to its first chapter.
  mockInFront = false;
  await act(async () => tree.update(page()));
  entries = [{ id: 9, workId: '9', chapter: 3, chapterEnd: 0 }, ...entries.filter(({ id }) => id !== 9)];
  historyDAO.getPaginatedHistory.mockClear();
  mockInFront = true;
  act(() => tree.update(page()));
  expect(tree.root.findAllByType('LoadingSpinner')).toEqual([]);
  await act(async () => {});
  expect(historyDAO.getPaginatedHistory.mock.calls).toEqual([[40, 0]]);
  expect(shown()).toHaveLength(40);
  expect(shown().slice(0, 3)).toEqual([9, 45, 44]);
  await scrollDown();
  expect(new Set(shown()).size).toBe(45);

  act(() => mockAgain());
  expect(mockPush).toHaveBeenCalledWith('Work', expect.objectContaining({ workId: '9', loadChapter: 0 }));
  act(() => tree.unmount());
});

test.each([
  ['picked', { start: '2026-12-25', end: null }],
  ['cleared', { start: null, end: null }],
])('days %s in the calendar and never applied change nothing, also not on the way back', async (_name, other) => {
  mockStrings = require('../../languages/en.json');
  const days = [];
  const historyDAO = {
    getPaginatedHistory: async () => [{ id: 1, workId: '1' }, { id: 2, workId: '2' }],
    getHistoryByDateRange: async start => (days.push(new Date(start).getDate()), [{ id: 2, workId: '2' }]),
    getHistoryCountByDateRange: async () => 1,
    getReadingDates: async () => [],
    getTotalHistoryCount: async () => 2,
  };
  const workDAO = { get: async () => null };
  const page = () => <HistoryScreen currentTheme={{}} historyDAO={historyDAO} workDAO={workDAO} />;
  let tree;
  await act(async () => { tree = create(page()); });
  const calendar = () => tree.root.findByType('CalendarModal').props;
  await act(async () => calendar().onDateRangeChange({ start: '2026-12-20', end: null }));
  await act(async () => calendar().onApplyFilter());
  await act(async () => calendar().onDateRangeChange(other));
  await act(async () => calendar().onClose());
  mockInFront = false;
  await act(async () => tree.update(page()));
  mockInFront = true;
  await act(async () => tree.update(page()));
  expect(tree.root.findByType('HistoryList').props.history.map(({ id }) => id)).toEqual([2]);
  expect(days).toEqual([20, 20]);
  act(() => tree.unmount());
});
