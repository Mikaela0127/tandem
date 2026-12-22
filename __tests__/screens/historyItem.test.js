import React from 'react';
import { act, create } from 'react-test-renderer';
import HistoryItem from '../../main/components/History/Item';

jest.mock('react-native', () => ({
  Platform: { select: options => options.default },
  Pressable: 'Pressable',
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, values) => [key, ...Object.values(values ?? {})].join(' ') }),
}));

const textsOf = date => {
  let tree;
  act(() => {
    tree = create(
      <HistoryItem
        item={{ id: 1, book_title: 'A', book_author: 'B', date, chapter: 0 }}
        currentTheme={{}}
      />,
    );
  });
  return tree.root.findAllByType('Text').map(({ props }) => [props.children].flat().join(''));
};

const DAY = 86400000;

test('says when a work was read', () => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 22, 9, 0));
  const now = Date.now();
  expect(textsOf(now)[1]).toMatch(/^component_history_item_date_today .*9:00/);
  expect(textsOf(now - 10 * 3600000)[1]).toMatch(/date_yesterday .*11:00/);
  expect(textsOf(now - 3 * DAY)[1]).toBe('component_history_item_date_day 3');
  expect(textsOf(now - 21 * DAY)[1]).toMatch(/2026/);
  jest.useRealTimers();
});
