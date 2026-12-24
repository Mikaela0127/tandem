// Every entry of the More screen opens a screen that the navigator knows.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { act, create } from 'react-test-renderer';
import MoreScreen from '../../main/screens/More';

const mockPush = jest.fn();

jest.mock('react-native', () => ({
  DeviceEventEmitter: { addListener: () => ({ remove() {} }) },
  Platform: { select: options => options.default },
  ScrollView: 'ScrollView',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ push: mockPush }) }));
jest.mock('../../main/screens/MoreSplit', () => 'MoreSplit');
jest.mock('../../main/components/app/SidebarButton', () => 'SidebarButton');
jest.mock('../../main/utils/shell', () => ({ useOwnTitle: () => false }));

const root = path.join(__dirname, '..', '..');
const LANGUAGES = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr'];

function render() {
  let tree;
  act(() => {
    tree = create(<MoreScreen currentTheme={{}} />);
  });
  return tree.root;
}

describe('More', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('opens every screen it lists', () => {
    render()
      .findAllByType('TouchableOpacity')
      .forEach(row => row.props.onPress());
    const opened = mockPush.mock.calls.map(([name]) => name);
    expect(opened).toEqual([
      'Account', 'Bookmarks', 'ReadLater', 'KudosHistory',
      'TranslationSettings', 'WordReplacer', 'Categories', 'Statistics',
      'Preferences', 'Storage', 'Help', 'About',
    ]);
    const app = fs.readFileSync(path.join(root, 'main/app.jsx'), 'utf8');
    const routes = [...app.matchAll(/<Stack\.Screen\s+name=\{?['"](\w+)['"]/g)].map(m => m[1]);
    expect(opened.filter(name => !routes.includes(name))).toEqual([]);
  });

  it('has a label in every language', () => {
    const keys = render()
      .findAllByType('Text')
      .map(text => text.props.children)
      .filter(text => !['AO3', 'Tandem'].includes(text));
    expect(keys).toHaveLength(13);
    LANGUAGES.forEach(language => {
      const strings = require(`../../languages/${language}.json`);
      expect(keys.filter(key => !strings[key])).toEqual([]);
    });
  });
});
