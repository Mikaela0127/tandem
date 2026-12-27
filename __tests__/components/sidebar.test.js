// The sidebar of a tablet: when it leaves a page that it lies over by itself.
import React from 'react';
import { act, create } from 'react-test-renderer';
import Sidebar from '../../main/components/app/Sidebar';
import { AppContext } from '../../main/app';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Keyboard: { dismiss: () => {} },
  Platform: { OS: 'android', select: options => options.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  useAnimatedStyle: () => null,
  useSharedValue: value => ({ value }),
  withTiming: value => value,
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0 }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext() }));
jest.mock('../../main/components/app/DisplayOptions', () => 'DisplayOptions');
jest.mock('../../main/components/common/Popover', () => 'Popover');
jest.mock('../../main/storage/dao/LibraryDAO', () => ({ onLibraryChanged: () => () => {} }));
jest.mock('../../main/utils/keyCommands', () => ({ useEscape: () => {} }));
jest.mock('../../main/utils/shell', () => ({
  fitsBeside: () => false,
  RAIL_WIDTH: 78,
  useShell: () => ({ kind: 'rail', inset: 78, fullWidth: 280 }),
}));
jest.mock('../../main/utils/useBack', () => ({ useBack: () => {} }));
jest.mock('../../main/utils/useDisplaySettings', () => ({ useDisplaySettings: () => ({}) }));
jest.mock('../../main/utils/windowSize', () => ({ useTextScale: () => 1, useWindowWidth: () => 834 }));

test('it folds, and its dialog closes, when a tapped notification leads to another place', async () => {
  const sidebar = activeScreen => (
    <AppContext.Provider value={{ currentTheme: {}, activeScreen }}>
      <Sidebar goTo={() => {}} />
    </AppContext.Provider>
  );
  let tree;
  const button = label => tree.root.findAllByType('Pressable').find(({ props }) => props.accessibilityLabel === label);
  const open = () => [!!button('general_close'), tree.root.findByType('Popover').props.visible];
  await act(async () => {
    tree = create(sidebar('library'));
  });
  act(() => button('sidebar_unfold').props.onPress());
  act(() => button('component_side_menu_title').props.onPress());
  expect(open()).toEqual([true, true]);
  act(() => tree.update(sidebar('update')));
  expect(open()).toEqual([false, false]);
  act(() => tree.unmount());
});
