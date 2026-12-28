// "No comments" is said only when AO3 sent none; anything else that goes wrong throws.
jest.mock('ky', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../main/web/pauseNotice', () => ({ noticeUnlessShown: jest.fn(), showPauseNotice: jest.fn() }));

import ky from 'ky';
import { ao3Pacer, RateLimitedError } from '../../main/web/ao3Pace';
import { noticeUnlessShown } from '../../main/web/pauseNotice';
import { fetchComments } from '../../main/web/worksScreen/fetchComments';
import { deviceLog, refusedPage, SESSION } from '../helpers/deviceLog';

const answer = text => ky.get.mockReturnValueOnce({ text: async () => text });
const fail = error => ky.get.mockReturnValueOnce({ text: async () => { throw error; } });

// The shape of AO3's show_comments.js.erb, escaped as Rails' escape_javascript does.
const escaped = html => html.replace(/<\//g, '<\\/').replace(/"/g, '\\"').replace(/\n/g, '\\n');
const reply = (items = '', pages = '') =>
  [
    `$j("#comments_placeholder").html("${escaped(pages)}");`,
    `$j("#comments_placeholder").append("${escaped(`<!-- START thread -->\n<ol class="thread">\n${items}<!-- END thread -->\n`)}");`,
    '$j("#comments_placeholder").append("</ol>");',
  ].join('\n');
const deleted = id =>
  `  <li class="odd comment" id="comment_${id}" role="article">\n      <p>\n        (Previous comment deleted.)\n      </p>\n</li>\n`;

const setCannotNext = jest.fn();
const load = () => fetchComments(setCannotNext, () => {}, false, true, 5, 1);

let quiet;
beforeEach(() => {
  jest.clearAllMocks();
  quiet = [
    jest.spyOn(console, 'error').mockImplementation(() => {}),
    jest.spyOn(console, 'log').mockImplementation(() => {}),
  ];
});
afterEach(() => quiet.forEach(spy => spy.mockRestore()));

test('a work without comments gives an empty list', async () => {
  answer(reply());
  await expect(load()).resolves.toEqual([]);
  expect(setCannotNext).toHaveBeenCalledWith(true);
});

test('deleted comments at the top are kept, with the replies below them', async () => {
  answer(reply(`${deleted(1)}<li>\n<!-- START thread -->\n<ol class="thread">\n${deleted(2)}<!-- END thread -->\n</ol>\n</li>\n`));
  const comments = await load();
  expect(comments).toMatchObject([{ id: '1', isDeleted: true, children: [{ id: '2', isDeleted: true }] }]);
});

test('several deleted comments at the top are all kept', async () => {
  answer(reply(deleted(1) + deleted(2)));
  expect((await load()).map(c => c.id).sort()).toEqual(['1', '2']);
});

test('a comment with a quotation mark, bracket and semicolon does not cut the page short', async () => {
  const text = deleted(1).replace('(Previous comment deleted.)', 'I yelled (at "him"); then slept');
  answer(reply(text + deleted(2)));
  expect((await load()).map(c => c.id).sort()).toEqual(['1', '2']);
});

test('a failed request throws', async () => {
  fail(new Error('Network request failed'));
  await expect(load()).rejects.toThrow('Network request failed');
  expect(noticeUnlessShown).not.toHaveBeenCalled();
});

test("refused comments leave their status in the device's log, not their address or the login session sent with them", async () => {
  const { console: device, lines } = deviceLog();
  console.error.mockImplementation(device.error);
  const error = refusedPage(404, 'https://archiveofourown.org/comments/show_comments?work_id=5&page=1');
  fail(error);
  await expect(load()).rejects.toBe(error);
  expect(lines).toEqual([expect.stringMatching(/Error fetching comments.*status code 404/)]);
  for (const part of [SESSION, 'archiveofourown', 'work_id']) expect(lines[0]).not.toContain(part);
  expect(error.response.status).toBe(404);
});

test.each([
  ['another page', '<!DOCTYPE html><html><body>Log in</body></html>'],
  ['comments in an unknown form', reply('<li class="note">Lovely</li>')],
])('%s throws, and says nothing about a next page', async (_name, text) => {
  answer(text);
  await expect(load()).rejects.toThrow('for work or chapter 5');
  expect(setCannotNext).not.toHaveBeenCalled();
});

test("AO3's rate limit keeps its notice, and is not asked again", async () => {
  const run = jest.spyOn(ao3Pacer, 'run').mockRejectedValueOnce(new RateLimitedError(0, 'url'));
  await expect(load()).rejects.toBeInstanceOf(RateLimitedError);
  expect(noticeUnlessShown).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(1);
  run.mockRestore();
});
