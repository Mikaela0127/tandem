// What Browse asks AO3 for, from each way a search can start: every field of the form, one
// after the other.
import React from 'react';
import { act, create } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BrowseScreen from '../../main/screens/Browse';
import { fetchFilteredWorks } from '../../main/web/browse/fetchWorks';
import { fetchTagWorks } from '../../main/web/browse/fetchTagsWorks';
import { OLD_FORMS, SEARCH_FORMS } from '../helpers/searchForms';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => {
  const still = { start: done => done?.({ finished: true }) };
  const nothing = () => ({ remove: () => {} });
  const { EventEmitter } = require('events');
  const emitter = new EventEmitter();
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: jest.fn() },
    Animated: {
      timing: () => still,
      Value: class { setValue() {} stopAnimation() {} },
      View: 'AnimatedView',
    },
    BackHandler: { addEventListener: nothing },
    DeviceEventEmitter: {
      emit: (name, value) => emitter.emit(name, value),
      addListener: (name, listener) => {
        emitter.on(name, listener);
        return { remove: () => emitter.off(name, listener) };
      },
    },
    Dimensions: { get: () => ({ width: 390, height: 844 }), addEventListener: nothing },
    Keyboard: { dismiss: jest.fn(), isVisible: () => false },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    PixelRatio: { getFontScale: () => 1 },
    Platform: { OS: 'ios', select: options => options.ios },
    RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-i18next', () => {
  const t = key => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const kept = new Map();
  return {
    getItem: jest.fn(async key => kept.get(key) ?? null),
    setItem: jest.fn(async (key, value) => { kept.set(key, value); }),
    clear: () => kept.clear(),
  };
});
jest.mock('../../main/components/common/AppModal', () => 'Modal');
jest.mock('../../main/components/common/CustomDropdown', () => Object.assign(() => null, { Item: () => null }));
jest.mock('../../main/components/Library/BookCard', () => 'BookCard');
jest.mock('../../main/components/Library/WorkList', () => 'WorkList');
jest.mock('../../main/utils/wideLayout', () => ({ useWideLayout: () => ({ filterPanel: 0 }) }));
jest.mock('../../main/web/other/tagUtils', () => ({ checkTagCanonical: jest.fn() }));
jest.mock('../../main/web/browse/fetchWorks', () => ({ fetchFilteredWorks: jest.fn(async () => ({ works: [] })) }));
jest.mock('../../main/web/browse/fetchTagsWorks', () => ({ fetchTagWorks: jest.fn(async () => ({ works: [] })) }));

let tree;
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await null; });

function Page(props) {
  const [selectedPreset, setSelectedPreset] = React.useState(props.selectedPreset);
  const [applyTempPreset, setApplyTempPreset] = React.useState(props.applyTempPreset ?? 0);
  return (
    <BrowseScreen
      currentTheme={{}}
      onSearchPanel={() => {}}
      {...{ selectedPreset, setSelectedPreset, applyTempPreset, setApplyTempPreset }}
    />
  );
}
const open = async props => {
  await act(async () => { tree = create(<Page {...props} />); });
  await settle();
};
const last = () => {
  const [found, tagged] = [fetchFilteredWorks.mock, fetchTagWorks.mock];
  const newest = Math.max(-1, ...tagged.invocationCallOrder) > Math.max(-1, ...found.invocationCallOrder);
  const [tagName, filters, page] = newest ? tagged.lastCall : [null, ...found.lastCall];
  return { tagName, filters: Object.entries(filters), page };
};

const WAYS = {
  // A tag tapped, or tags chosen in the sheet of a work.
  'a search from elsewhere': async form => {
    await AsyncStorage.setItem('tempPreset', JSON.stringify({ timestamp: 1, preset: form }));
    await open({ applyTempPreset: 1 });
  },
  'a preset of the search page': async form => {
    await AsyncStorage.setItem('SearchPresets', JSON.stringify({ presets: [{ name: 'P', preset: form }] }));
    await open({ selectedPreset: 'P' });
  },
  'the form': async form => {
    await AsyncStorage.setItem('tempPreset', JSON.stringify({ timestamp: 1, preset: form }));
    await open();
    const search = tree.root
      .findAllByType('TouchableOpacity')
      .find(button => button.findAllByProps({ children: 'screen_advancedSearch_search_button' }).length);
    await act(async () => search.props.onPress());
    await settle();
  },
};
// Where the three ways differ today: a preset loses its excluded tags and the tag whose page it
// is, and the form orders by best match what was stored without an order.
const asSent = (way, form, tagName, filters) => {
  if (way === 'a preset of the search page') {
    const { 'work_search[excluded_tag_names]': _forgotten, ...rest } = filters;
    return { tagName: null, filters: rest };
  }
  if (way === 'the form' && !form.sortBy) return { tagName, filters: { ...filters, 'work_search[sort_column]': '_score' } };
  return { tagName, filters };
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  fetchFilteredWorks.mockClear();
  fetchTagWorks.mockClear();
  AsyncStorage.clear();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  console.log.mockRestore();
});

describe.each(Object.keys(WAYS))('%s', way => {
  test.each(SEARCH_FORMS)('%s', async (_name, form, tagName, filters) => {
    await WAYS[way](form);
    const sent = asSent(way, form, tagName, filters);
    expect(last()).toEqual({ tagName: sent.tagName, filters: Object.entries(sent.filters), page: 1 });
  });
});

test.each(OLD_FORMS)('an old preset: %s', async (_name, form, tagName, filters) => {
  await WAYS['the form'](form);
  const sent = asSent('the form', form, tagName, filters);
  expect(last()).toEqual({ tagName, filters: Object.entries(sent.filters), page: 1 });
});
