// The arrow in the header of a page: 24 points wide, and met by a finger beside it.
import React from 'react';
import { act, create } from 'react-test-renderer';
import BackButton from '../../main/components/common/BackButton';

jest.mock('react-native', () => ({ TouchableOpacity: 'TouchableOpacity', View: 'View' }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('../../main/utils/morePane', () => ({ BesideList: require('react').createContext(false) }));
jest.mock('../../main/utils/shell', () => ({ useContentWidth: () => 400 }));
jest.mock('../../main/utils/wideLayout', () => ({ useWideLayout: () => ({ columns: 1 }) }));

global.IS_REACT_ACT_ENVIRONMENT = true;

test('takes a touch from 12 points around it', () => {
  const onPress = jest.fn();
  let tree;
  act(() => { tree = create(<BackButton onPress={onPress} />); });
  expect(tree.root.findByType('TouchableOpacity').props).toMatchObject({ hitSlop: 12, onPress });
  act(() => tree.unmount());
});
