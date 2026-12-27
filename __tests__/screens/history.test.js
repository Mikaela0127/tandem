// What the reader is told before the reading history is cleared.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import HistoryScreen from '../../main/screens/History';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockStrings;
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  DeviceEventEmitter: { addListener: () => ({ remove: () => {} }) },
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
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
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
