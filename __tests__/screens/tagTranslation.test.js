// When the tags of a screen are asked for. What is sent then is the translator's to decide.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useTagTranslations } from '../../main/screens/translation/tagTranslation';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockTranslate = jest.fn(async ({ tags }) => new Map(tags.map(tag => [tag, `${tag}!`])));
jest.mock('react-native', () => ({ Platform: { select: () => ({}) }, StyleSheet: { create: styles => styles }, Text: 'Text' }));
jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('react-i18next', () => ({}));
jest.mock('../../main/translation/runtime', () => ({}));
jest.mock('../../main/translation/cacheDb', () => ({}));
jest.mock('../../main/translation/configStore', () => ({}));
jest.mock('../../main/translation/readerPrefs', () => ({}));
jest.mock('../../main/translation/tags/translator', () => ({
  createTagTranslator: () => ({ translate: (...given) => mockTranslate(...given) }),
}));
jest.mock('../../main/screens/translation/glossaryShared', () => ({}));

let shown;
const Page = ({ tags, ...options }) => {
  shown = useTagTranslations(tags, options);
  return null;
};
let tree;
const show = props =>
  act(async () => {
    const page = <Page {...props} />;
    if (tree) tree.update(page);
    else tree = create(page);
  });
const aborted = () => mockTranslate.mock.calls.map(([{ signal }]) => signal.aborted);

test('tags are asked for once, and again with other settings', async () => {
  await show({ tags: ['Tea'], enabled: false, revision: null });
  expect(mockTranslate).not.toHaveBeenCalled();
  await show({ tags: ['Tea'], revision: 'zh-Hans' });
  await show({ tags: ['Tea'], revision: 'zh-Hans' });
  expect(aborted()).toEqual([false]);
  expect(shown).toEqual(new Map([['Tea', 'Tea!']]));

  mockTranslate.mockResolvedValueOnce(new Map());
  await show({ tags: ['Tea'], revision: 'off' });
  expect(aborted()).toEqual([true, false]);
  expect(shown).toEqual(new Map());
});
