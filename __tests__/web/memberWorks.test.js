// Which works AO3 shows to logged-in readers only, as its pages say.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isForMembers, noteReadersOf } from '../../main/web/memberWorks';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// As AO3 writes them (otwarchive, works/_preface, works/navigate and users/sessions/new). A guest's pages all have a
// small form to log in with.
const HEADER = '<div id="login"><a id="login-dropdown" href="/users/login">Log In</a><div id="small_login"><form action="/users/login"></form></div></div>';
const LOCK = '<img alt="(Restricted)" title="Restricted" src="/images/lockblue.png" width="15" height="15" />';
const work = (mark = '', text = '<p>Text</p>') =>
  `${HEADER}<div id="workskin"><div class="preface group"><h2 class="title heading">\n ${mark}\n A Title\n</h2></div><div id="chapters">${text}</div></div>`;
const LOGIN = `${HEADER}<h2 class="heading">Log in</h2><div id="loginform"><form id="new_user" action="/users/login"></form></div>`;
const INDEX = `${HEADER}<h2 class="heading">Chapter Index for <a href="/works/7">A Title</a></h2><ol class="chapter index group"></ol>`;

beforeEach(() => AsyncStorage.clear());

test('a work whose page has the lock, or in whose place the login page comes, is for members until its page has none', async () => {
  for (const page of [work(LOCK), LOGIN]) {
    await noteReadersOf('7', page);
    expect(await isForMembers('7')).toBe(true);
    expect(await isForMembers('70')).toBe(false);
    await noteReadersOf('7', work());
    expect(await isForMembers('7')).toBe(false);
  }
});

test.each([
  ['the index of the chapters', INDEX],
  ['a notice', `${HEADER}<p class="caution notice">This work could have adult content.</p>`],
  ['an empty page', ''],
])('%s does not say who may read the work', async (_, page) => {
  await noteReadersOf('7', page);
  expect(await isForMembers('7')).toBe(false);
  await noteReadersOf('7', work(LOCK));
  await noteReadersOf('7', page);
  expect(await isForMembers('7')).toBe(true);
});

test('what a story writes is not taken for the lock or the login page', async () => {
  const story = work('', '<p>&lt;div id="loginform"&gt; lockblue.png</p><h2><img src="/images/lockblue.png"></h2>');
  await noteReadersOf('7', story);
  expect(await isForMembers('7')).toBe(false);
});

test('the list keeps the works that were seen last', async () => {
  for (let id = 1; id <= 1001; id++) await noteReadersOf(String(id), LOGIN);
  expect(await isForMembers('1')).toBe(false);
  expect(await isForMembers('2')).toBe(true);
  expect(await isForMembers('1001')).toBe(true);
});

test.each(['{', '{"7":1}', 'null', '"7"'])('a list that cannot be read (%s) is an empty one', async text => {
  await AsyncStorage.setItem('MemberWorks', text);
  expect(await isForMembers('7')).toBe(false);
  await noteReadersOf('7', LOGIN);
  expect(await isForMembers('7')).toBe(true);
});

test('a storage that fails keeps no page from its reader', async () => {
  AsyncStorage.getItem.mockRejectedValueOnce(new Error('disk'));
  expect(await isForMembers('7')).toBe(false);
  AsyncStorage.setItem.mockRejectedValueOnce(new Error('disk'));
  await expect(noteReadersOf('7', LOGIN)).resolves.toBeUndefined();
});
