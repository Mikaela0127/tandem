// The author on the card of a work: a tap on the name opens the profile, where there is one.
import React from 'react';
import { act, create } from 'react-test-renderer';
import BookCard from '../../main/components/Library/BookCard';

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
jest.mock('../../main/utils/keyCommands', () => ({ useSecondaryClick: () => undefined }));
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
