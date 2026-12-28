// Whether the reader's account hides creators' styles, as the pages that the reader opens say.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hidesCreatorStyles, noteCreatorStyles } from '../../main/web/worksScreen/creatorStyles';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// As AO3 writes it (otwarchive, works/_work_header_navigation), in the page of a reader.
const link = word => `<li class="style">\n        <a href="/works/7?style=x">${word} Creator&#39;s Style</a>\n    </li>`;
const page = (item, text = '<p>Text</p>', out = '/users/logout') =>
  `<a rel="nofollow" data-method="delete" href="${out}">Log Out</a><ul class="work navigation actions">${item}</ul><div id="workskin">${text}</div>`;

beforeEach(async () => {
  await AsyncStorage.clear();
  AsyncStorage.setItem.mockClear();
});
afterEach(() => jest.restoreAllMocks());

test('the link of a work with a style says it, and it is stored only when it changes', async () => {
  expect(await hidesCreatorStyles()).toBe(false);
  await noteCreatorStyles(page(link('Hide')));
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  for (let i = 0; i < 2; i++) await noteCreatorStyles(page(link('Show')));
  expect(await hidesCreatorStyles()).toBe(true);
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  // As the WebView gives the page.
  await noteCreatorStyles(page(link('Hide').replace('&#39;', "'")));
  expect(await hidesCreatorStyles()).toBe(false);
});

test.each([
  ['a work without a style', page('')],
  ['a story that has the same words', page('', link('Hide'))],
  ['a page for a guest', page(link('Hide'), '', '/users/login')],
  ['a page without a work', link('Hide')],
  ['an empty page', ''],
  ['no page', undefined],
])('%s says nothing', async (_, html) => {
  await noteCreatorStyles(page(link('Show')));
  await noteCreatorStyles(html);
  expect(await hidesCreatorStyles()).toBe(true);
});

test('a storage that fails holds up nothing', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'));
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
  await expect(noteCreatorStyles(page(link('Show')))).resolves.toBeUndefined();
  expect(await hidesCreatorStyles()).toBe(false);
});
