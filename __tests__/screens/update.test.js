// The Updates page: what it shows when a tap on a notification leads there once more.
import React from 'react';
import { act, create } from 'react-test-renderer';
import UpdateScreen from '../../main/screens/Update';
import { run } from '../../main/web/updater';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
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
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('../../main/components/Update/UpdateBookCard', () => 'Card');
jest.mock('../../main/components/app/SidebarButton', () => 'SidebarButton');
jest.mock('../../main/components/common/DayGroup', () => ({ children }) => children);
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 390, useOwnTitle: () => false }));
jest.mock('../../main/utils/wideLayout', () => ({ usePageSides: () => null, useWideLayout: () => ({ columns: 1 }) }));
jest.mock('../../main/web/updater', () => ({ run: jest.fn() }));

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
