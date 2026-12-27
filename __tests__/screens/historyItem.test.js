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
const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ push: mockPush }) }));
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

test.each([
  ['back in the first chapter', { chapter: 3, chapterEnd: 0 }, 'component_history_item_chapter_start_end 4 1', 0],
  ['further on', { chapter: 0, chapterEnd: 2 }, 'component_history_item_chapter_start_end 1 3', 2],
  ['in the chapter it began in', { chapter: 3, chapterEnd: 3 }, 'component_history_item_chapter_start 4', 3],
  ['without an end', { chapter: 3, chapterEnd: null }, 'component_history_item_chapter_start 4', 3],
])('an entry that ended %s says so and leads there', (_name, chapters, says, opens) => {
  mockPush.mockClear();
  let tree;
  act(() => {
    tree = create(<HistoryItem item={{ id: 1, workId: '7', date: Date.now(), ...chapters }} currentTheme={{}} />);
  });
  expect([tree.root.findAllByType('Text').at(-1).props.children].flat().join('')).toBe(says);
  act(() => tree.root.findByType('Pressable').props.onPress());
  expect(mockPush).toHaveBeenCalledWith('Work', expect.objectContaining({ loadChapter: opens }));
});
