// The author on the card of a work: a tap on the name opens the profile, where there is one.
import React from 'react';
import { act, create } from 'react-test-renderer';
import BookCard from '../../main/components/Library/BookCard';
import InAppBrowser from '../../main/utils/inAppBrowser';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: options => options.ios },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: require('../helpers/english').t }) }));
const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ push: mockPush }) }));
jest.mock('../../main/components/Library/BookDetailsModal', () => 'BookDetailsModal');
jest.mock('../../main/components/Library/QuickActionsModal', () => 'QuickActionsModal');
jest.mock('../../main/components/Library/CardDialogs', () => ({ useCardDialogs: () => null }));
jest.mock('../../main/components/Library/TagLine', () => 'TagLine');
jest.mock('../../main/components/Library/useReading', () => ({ useReading: () => null }));
jest.mock('../../main/components/common/FourSquare', () => 'FourSquare');
jest.mock('../../main/components/common/HtmlTextRenderer', () => 'HtmlTextRenderer');
jest.mock('../../main/utils/inAppBrowser', () => ({ open: jest.fn() }));
let mockSecondClick;
jest.mock('../../main/utils/keyCommands', () => ({ useSecondaryClick: open => { mockSecondClick = open; } }));
jest.mock('../../main/screens/translation/resultTranslation', () => ({
  ResultAttribution: 'ResultAttribution',
  ResultTitle: 'ResultTitle',
  showsResult: () => false,
  useResultTranslation: () => ({}),
}));

// Where a tap on the author leads, and what VoiceOver offers for the card.
const card = (author, viewMode) => {
  let tree;
  act(() => {
    tree = create(
      <BookCard book={{ id: '7', title: 'Tea', author, words: '900', likes: 0 }} viewMode={viewMode} theme={{ statusBadge: {} }} />,
    );
  });
  let touched = tree.root.find(({ type, props }) => type === 'Text' && [].concat(props.children)[0] === `by ${author}`);
  // The innermost one that takes a tap has it.
  while (!touched.props.onPress) touched = touched.parent;
  mockPush.mockClear();
  touched.props.onPress();
  const actions = tree.root.find(({ props }) => props.accessibilityActions).props.accessibilityActions.map(({ label }) => label);
  act(() => tree.unmount());
  const [page, { username, workId }] = mockPush.mock.lastCall;
  return { opens: [page, username ?? workId], actions };
};

test.each(['small', 'med', 'full'])('the author of a work has a profile to open (%s)', viewMode => {
  expect(card('someone', viewMode)).toEqual({
    opens: ['User', 'someone'],
    actions: ['More Info', 'Quick actions', 'User profile: someone'],
  });
});

// The library of an earlier version can have either for such a work.
test.each(['Anonymous', 'Unknown author'])('"%s" has none: a tap there opens the work, as beside it', author => {
  for (const viewMode of ['small', 'med', 'full']) {
    expect(card(author, viewMode)).toEqual({ opens: ['Work', '7'], actions: ['More Info', 'Quick actions'] });
  }
});

// A bookmark can be of a series, or of a work outside AO3: neither has a number of a work.
describe('a bookmark that is no work', () => {
  const address = 'https://archiveofourown.org/series/12';
  const workDAO = { get: jest.fn(async () => null) };
  const draw = (book, viewMode) => {
    let tree;
    act(() => {
      tree = create(
        <BookCard
          book={{ id: null, title: 'Tea', author: 'someone', words: '900', likes: '?', address, ...book }}
          viewMode={viewMode}
          theme={{ statusBadge: {} }}
          workDAO={workDAO}
          jsonSettings={{ showStatusBadge: true }}
        />,
      );
    });
    return tree;
  };

  test.each(['small', 'med', 'full'])('opens its own page on AO3, and nothing that needs a work (%s)', viewMode => {
    mockPush.mockClear();
    InAppBrowser.open.mockClear();
    const tree = draw({ author: 'Unknown author' }, viewMode);
    // Neither the button for its details nor the tags that open them.
    const [entry, ...others] = tree.root.findAll(({ type, props }) => type === 'TouchableOpacity' && props.onPress);
    expect(others.map(({ props }) => props.accessibilityLabel)).toEqual([]);
    expect(entry.props).toMatchObject({ accessibilityRole: 'link', accessibilityActions: [] });
    act(() => entry.props.onPress());
    expect(InAppBrowser.open.mock.calls.map(([url]) => url)).toEqual([address]);
    expect(mockPush).not.toHaveBeenCalled();
    // Held, or clicked with the second mouse button.
    expect(entry.props.onLongPress).toBeUndefined();
    act(() => mockSecondClick({ nativeEvent: {} }));
    expect(tree.root.findAll(({ type }) => /Modal$/.test(type)).map(({ type }) => type)).toEqual([]);
    expect(workDAO.get).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  test('shows its tags as a work does, but they open nothing', () => {
    const shown = viewMode => {
      const tree = draw({ author: 'Unknown author', tags: ['Fluff', 'Angst', 'Slow Burn', 'Cats', 'Rain'] }, viewMode);
      const texts = tree.root.findAllByType('Text').map(({ props }) => props.children);
      const buttons = tree.root.findAll(({ type, props }) => type === 'TouchableOpacity' && props.onPress).length;
      act(() => tree.unmount());
      return { tags: texts.filter(text => /^(Fluff|Angst|Slow Burn|Cats|Rain|\+\d|.*tags.*)$/i.test(text)), buttons };
    };
    expect(shown('full')).toEqual({ tags: ['Fluff', 'Angst', 'Slow Burn', '+2'], buttons: 1 });
    // Where only a button for them stands on the card of a work, there is none.
    expect(shown('med')).toEqual({ tags: [], buttons: 1 });
  });

  test('has its author all the same, where AO3 links one', () => {
    expect(
      draw({}, 'med').root.find(({ props }) => props.accessibilityActions).props.accessibilityActions.map(({ name }) => name),
    ).toEqual(['author']);
  });
});
