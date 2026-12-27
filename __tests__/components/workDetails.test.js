// What the page of a work says of it under the summary, or beside the chapters.
import React from 'react';
import { act, create } from 'react-test-renderer';
import WorkDetails, { useDetailTranslations } from '../../main/components/WorkScreen/WorkDetails';
import { useTagTranslations } from '../../main/screens/translation/tagTranslation';
import { formatAO3Date } from '../../main/utils/dates';

global.IS_REACT_ACT_ENVIRONMENT = true;

let mockScale = 1;
jest.mock('react-native', () => ({
  PixelRatio: { getFontScale: () => mockScale },
  Platform: { select: options => options.default },
  StyleSheet: { create: styles => styles, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
jest.mock('react-i18next', () => {
  const { t } = require('../helpers/english');
  return { useTranslation: () => ({ t }) };
});
const mockTranslations = [['Fluff', '甜文'], ['F/M', '女/男'], ['M/M', '男/男']];
jest.mock('../../main/screens/translation/tagTranslation', () => ({
  TagAttribution: 'TagAttribution',
  TagText: 'TagText',
  useTagTranslations: jest.fn(() => new Map(mockTranslations)),
}));

const WORK = {
  id: '900002',
  tags: Array.from({ length: 40 }, (_, i) => `Tag ${i + 1}`),
  rating: 'Explicit',
  warnings: ['Creator Chose Not To Use Archive Warnings', 'Major Character Death'],
  category: 'M/M',
  words: 610692,
  currentChapter: 167,
  chapterCount: 167,
  kudos: 1968,
  bookmarks: 744,
  hits: 88140,
  updated: Date.UTC(2026, 10, 2),
  language: 'English',
};
let tree;
const openTagSearch = jest.fn();
const onShowAllTags = jest.fn();

const Page = ({ work, compact }) => (
  <WorkDetails
    work={work}
    translations={useDetailTranslations(work, compact, 3)}
    compact={compact}
    theme={{}}
    openTagSearch={openTagSearch}
    onShowAllTags={onShowAllTags}
  />
);
const show = (work, compact = true) =>
  act(() => {
    tree = create(<Page work={{ ...WORK, ...work }} compact={compact} />);
  });
const textOf = node => {
  if (typeof node === 'string') return node;
  if (node.type === 'TagText') return node.props.tag;
  return node.children.map(textOf).join('');
};
const buttons = () => tree.root.findAllByType('TouchableOpacity');
// [label, value], each row as one stop of a screen reader.
const rows = () =>
  tree.root
    .findAll(node => node.type === 'View' && node.props.accessible)
    .map(row => row.children.map(textOf));

beforeEach(() => {
  jest.clearAllMocks();
  mockScale = 1;
});
afterEach(() => act(() => tree.unmount()));

test('under the summary: six tags on a line each, the way to all of them, and three rows', () => {
  show();
  expect(buttons().map(textOf)).toEqual(['Tag 1', 'Tag 2', 'Tag 3', 'Tag 4', 'Tag 5', 'Tag 6', 'See all tags (40)']);
  const tags = tree.root.findAllByType('TagText').slice(0, 6);
  expect(tags.map(({ props }) => props.numberOfLines)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(rows()).toEqual([
    ['Rating', 'Explicit'],
    ['Warnings', 'Creator Chose Not To Use Archive WarningsMajor Character Death'],
    ['Categories', 'M/M'],
  ]);
});

test('beside the chapters: twelve tags, and the numbers too', () => {
  show({}, false);
  expect(buttons()).toHaveLength(13);
  expect(tree.root.findAllByType('TagText')[0].props.numberOfLines).toBeUndefined();
  expect(rows().map(([label]) => label).slice(0, 3)).toEqual(['Rating', 'Warnings', 'Categories']);
  expect(rows().slice(3)).toEqual([
    ['Word Count', '610,692'],
    ['Chapters', '167/167 · Complete'],
    ['Kudos', '1,968'],
    ['Bookmarks', '744'],
    ['Hits', '88,140'],
    ['Date Updated', formatAO3Date(WORK.updated)],
    ['Language', 'English'],
  ]);
  act(() => buttons().at(-1).props.onPress());
  expect(onShowAllTags).toHaveBeenCalledTimes(1);
  show({ currentChapter: 3, chapterCount: 20 }, false);
  expect(rows()[4]).toEqual(['Chapters', '3/20 · In progress']);
});

test('a tap on a tag searches for it, the last button shows all of them', () => {
  show({ tags: ['Fluff'] });
  const [tag, all] = buttons();
  // A tag is less high than a finger needs.
  for (const { props } of [tag, all]) expect(props.hitSlop).toEqual({ top: 8, bottom: 8 });
  act(() => tag.props.onPress());
  expect(openTagSearch.mock.calls).toEqual([['Fluff']]);
  act(() => all.props.onPress());
  expect(onShowAllTags).toHaveBeenCalledTimes(1);
  // Translated, with the credit some engines ask for.
  expect(tag.findByType('TagText').props.translation).toBe('甜文');
  expect(tree.root.findByType('TagAttribution').props).toMatchObject({ tags: ['Fluff'], translations: new Map(mockTranslations) });
});

test.each([['None'], ['No category'], [null], ['']])('without a category (%j) there is no row for it', category => {
  for (const compact of [true, false]) {
    show({ category }, compact);
    expect(rows().map(([label]) => label)).not.toContain('Categories');
    expect(tree.root.findAllByType('TagText').map(({ props }) => props.tag)).not.toContain(category);
  }
});

test('a work with nothing but a rating', () => {
  show({ tags: [], warnings: [], category: 'None' });
  expect(buttons()).toEqual([]);
  expect(rows()).toEqual([['Rating', 'Explicit']]);
});

test('a work of which nothing is stored leaves no line behind', () => {
  const lines = () =>
    tree.root.findAllByType('View').filter(({ props }) => [].concat(props.style).flat().some(style => style?.borderTopWidth));
  show({});
  expect(lines()).toHaveLength(1);
  show({ tags: [], warnings: [], category: null, rating: null });
  expect(lines()).toHaveLength(0);
});

test('each of several categories has its own translation', () => {
  show({ category: 'F/M, M/M' });
  expect(rows()[2]).toEqual(['Categories', 'F/M, M/M']);
  const translated = tree.root.findAllByType('TagText').filter(({ props }) => props.translation);
  expect(translated.map(({ props }) => [props.tag, props.translation])).toEqual([
    ['F/M', '女/男'],
    ['M/M', '男/男'],
  ]);
});

test('only what is on show is translated', () => {
  show({ category: 'F/M, M/M' });
  const vocabulary = ['Explicit', 'F/M', 'M/M', ...WORK.warnings];
  const given = { revision: 3, workId: '900002' };
  expect(useTagTranslations).toHaveBeenLastCalledWith(WORK.tags.slice(0, 6), { ...given, vocabulary });
  show({ category: 'None' }, false);
  expect(useTagTranslations).toHaveBeenLastCalledWith(WORK.tags.slice(0, 12), {
    ...given,
    vocabulary: ['Explicit', ...WORK.warnings],
  });
});

test('a page still without its work asks for nothing', () => {
  const Waiting = () => (useDetailTranslations(null, true, 0), null);
  act(() => {
    tree = create(<Waiting />);
  });
  expect(useTagTranslations).toHaveBeenCalledWith([], { revision: 0, workId: undefined, vocabulary: [] });
});

describe('with large text', () => {
  const styleOf = ({ props }) => Object.assign({}, ...[props.style].flat(3).filter(Boolean));
  const inRows = type => tree.root.findAll(node => node.type === 'View' && node.props.accessible).map(type);
  const directions = () => inRows(row => styleOf(row).flexDirection);

  test('a label stands over what it names, on a phone', () => {
    mockScale = 1.3;
    show();
    expect(directions()).toEqual(['row', 'row', 'row']);
    mockScale = 1.5;
    show();
    expect(directions()).toEqual(['column', 'column', 'column']);
    show({}, false);
    expect(new Set(directions())).toEqual(new Set(['row']));
  });

  test('a label over its value takes the width of the page, not more', () => {
    const labelWidths = () => inRows(row => styleOf(row.children[0]).minWidth);
    mockScale = 1.3;
    show();
    expect(labelWidths()[0]).toBeCloseTo(132.6);
    mockScale = 3.5;
    show();
    expect(labelWidths()).toEqual([undefined, undefined, undefined]);
  });
});
