// One heart for a work, on its page and at the end of its chapters. No request goes to AO3.
import React, { useLayoutEffect } from 'react';
import { act, create } from 'react-test-renderer';
import Toast from 'react-native-toast-message';
import { KudoHistoryDAO } from '../../main/storage/dao/KudosHistoryDAO';
import { useKudos } from '../../main/utils/useKudos';
import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import sendKudo, { isLoggedIn } from '../../main/web/other/kudoRequest';
import { showPauseNotice } from '../../main/web/pauseNotice';
import { phoneDb } from '../helpers/phoneDb';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: require('../helpers/english').t }) }));
jest.mock('i18next', () => ({ t: require('../helpers/english').t }));
jest.mock('../../main/web/other/kudoRequest', () => ({ __esModule: true, default: jest.fn(), isLoggedIn: jest.fn() }));

let db;
let kudos;
let opened;
// A page with a heart of its own, as useKudos gives it.
const open = (workId, options) => {
  const page = {};
  const Page = () => {
    page.heart = useKudos(workId, kudos, options);
    return null;
  };
  let tree;
  act(() => { tree = create(<Page />); });
  page.close = () => act(() => tree.unmount());
  page.tap = () => act(async () => { page.heart.give(); });
  page.look = () => [page.heart.given, page.heart.sending];
  opened.push(page);
  return page;
};
const settled = () => act(async () => {});
const EMPTY = [false, false];
const SENDING = [false, true];
const GIVEN = [true, false];
const said = () => Toast.show.mock.calls.map(([{ type, text1, text2 }]) => [type, text1, text2].filter(Boolean));
const kept = () => db.raw.prepare('SELECT * FROM kudo_history ORDER BY workId').all().map(({ workId, date }) => [workId, date]);
// AO3 answers when the test says so.
const later = () => {
  let answer;
  sendKudo.mockReturnValueOnce(new Promise((resolve, reject) => { answer = { resolve, reject }; }));
  return { arrives: value => act(async () => answer.resolve(value)), fails: error => act(async () => answer.reject(error)) };
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(5000);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  db = phoneDb();
  db.raw.exec('CREATE TABLE kudo_history (workId TEXT PRIMARY KEY, date INTEGER NOT NULL)');
  kudos = new KudoHistoryDAO(db);
  opened = [];
  sendKudo.mockReset();
  isLoggedIn.mockResolvedValue(false);
});
afterEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  opened.forEach(page => page.close());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('sends once, fills, says so and goes into the history', async () => {
  const answer = later();
  const page = open('7', { toast: { position: 'bottom' } });
  expect(page.look()).toEqual(EMPTY);
  await page.tap();
  expect(page.look()).toEqual(SENDING);
  await page.tap();
  await answer.arrives('sent');
  expect(sendKudo.mock.calls).toEqual([['7']]);
  expect(page.look()).toEqual(GIVEN);
  expect(Toast.show.mock.calls).toEqual([[{ type: 'success', text1: 'Success', text2: 'Kudo sent successfully!', position: 'bottom' }]]);
  expect(kept()).toEqual([['7', 5000]]);
});

test('kudos given before are said to be so, fill the heart, and keep their day in the history', async () => {
  sendKudo.mockResolvedValue('before');
  await kudos.add({ workId: '7', date: 1000 });
  for (const id of ['7', '8']) {
    const page = open(id);
    await page.tap();
    expect(page.look()).toEqual(GIVEN);
  }
  expect(said()).toEqual([['info', 'You have already left kudos on this work.'], ['info', 'You have already left kudos on this work.']]);
  expect(kept()).toEqual([['7', 1000], ['8', 5000]]);
});

test('where AO3 has not said whether they are new, it fills and says "sent", and earlier ones keep their day', async () => {
  sendKudo.mockResolvedValue('given');
  await kudos.add({ workId: '7', date: 1000 });
  for (const id of ['7', '8']) {
    const page = open(id);
    await page.tap();
    expect(page.look()).toEqual(GIVEN);
  }
  expect(said()).toEqual([['success', 'Success', 'Kudo sent successfully!'], ['success', 'Success', 'Kudo sent successfully!']]);
  expect(kept()).toEqual([['7', 1000], ['8', 5000]]);
});

test.each([
  ["AO3's reason, where it refuses", async () => { throw new Ao3Refusal('Sorry, you have been blocked.'); }, 'Sorry, you have been blocked.'],
  ['what to do, where there is no answer', async () => { throw new Error('offline'); }, 'Failed to send kudo. Please try again.'],
  ['the same where another page came', async () => false, 'Failed to send kudo. Please try again.'],
])('it stays empty and says %s', async (_name, answer, words) => {
  sendKudo.mockImplementationOnce(answer);
  const page = open('7');
  await page.tap();
  expect(page.look()).toEqual(EMPTY);
  expect(said()).toEqual([['error', 'Error', words]]);
  expect(kept()).toEqual([]);
  // The next tap tries again.
  sendKudo.mockResolvedValueOnce('sent');
  await page.tap();
  expect(page.look()).toEqual(GIVEN);
});

let clock = 0;
// The pause can be met while the page of the work is asked for, which leaves the notice to its caller, or with the
// kudos themselves (pacedFetch.js). A pause that begins here has been told by the pacer.
test.each([
  ['goes on and nobody has told it', () => {}, false],
  ['goes on and has just been told', showPauseNotice, false],
  ['begins with this request', showPauseNotice, true],
])('while a pause that AO3 has asked for %s, its notice is the only one', async (_name, tell, startedPause) => {
  // Each a while after the notice of the one before.
  const now = (clock += 60 * 1000);
  Date.now.mockReturnValue(now);
  sendKudo.mockImplementationOnce(async () => {
    const retryAt = now + 3 * 60 * 1000;
    tell(retryAt);
    throw Object.assign(new RateLimitedError(retryAt, 'https://example.org/'), { startedPause });
  });
  const page = open('7', { toast: { position: 'bottom' } });
  await page.tap();
  expect(said()).toEqual([['info', 'AO3 asked for a pause', 'Too many requests from this network. Try again in about 3 min.']]);
  expect(page.look()).toEqual(EMPTY);
  expect(kept()).toEqual([]);
  sendKudo.mockResolvedValueOnce('sent');
  await page.tap();
  expect(page.look()).toEqual(GIVEN);
});

test('the history fills it from the start only where that is asked for', async () => {
  await kudos.add({ workId: '7', date: 1000 });
  const [reader, workPage, another] = [open('7', { remembered: true }), open('7'), open('8', { remembered: true })];
  await settled();
  expect([reader, workPage, another].map(page => page.look())).toEqual([GIVEN, EMPTY, EMPTY]);
});

// The history does not say whose kudos it holds. AO3 counts those of a reader by the account, and those of guests by
// their network.
describe('a heart that the history has filled', () => {
  const BEFORE = ['info', 'You have already left kudos on this work.'];
  const full = async () => {
    await kudos.add({ workId: '7', date: 1000 });
    const page = open('7', { remembered: true });
    await settled();
    return page;
  };

  test('sends nothing more while nobody is logged in, or where that cannot be told', async () => {
    const page = await full();
    await page.tap();
    isLoggedIn.mockRejectedValueOnce(new Error('no keychain'));
    await page.tap();
    expect(sendKudo).not.toHaveBeenCalled();
    expect(said()).toEqual([BEFORE, BEFORE]);
    expect([page.look(), kept()]).toEqual([GIVEN, [['7', 1000]]]);
  });

  test.each([
    ['has left none', 'sent', ['success', 'Success', 'Kudo sent successfully!'], 5000],
    ['has left some', 'before', BEFORE, 1000],
    ['has most likely left some, as AO3 has taken the tap without a word', 'given', BEFORE, 1000],
  ])('asks AO3 once for the account that is logged in when it is tapped, which %s', async (_name, answer, notice, day) => {
    const page = await full();
    isLoggedIn.mockResolvedValue(true);
    const ao3 = later();
    // Two quick taps.
    await act(async () => { page.heart.give(); page.heart.give(); });
    expect(page.look()).toEqual([true, true]);
    await ao3.arrives(answer);
    expect(sendKudo.mock.calls).toEqual([['7', { asMember: true }]]);
    expect(said()).toEqual([notice]);
    expect([page.look(), kept()]).toEqual([GIVEN, [['7', day]]]);
    // Now it is certain.
    await page.tap();
    expect(sendKudo).toHaveBeenCalledTimes(1);
    expect(said()).toEqual([notice, BEFORE]);
  });

  test.each([
    ['there is no connection', async () => { throw new Error('offline'); }, BEFORE],
    ['another page came', async () => false, BEFORE],
    ['AO3 refuses', async () => { throw new Ao3Refusal('Sorry, you have been blocked.'); }, ['error', 'Error', 'Sorry, you have been blocked.']],
  ])('stays full where %s, and the next tap asks again', async (_name, answer, notice) => {
    const page = await full();
    isLoggedIn.mockResolvedValue(true);
    sendKudo.mockImplementationOnce(answer);
    await page.tap();
    expect(said()).toEqual([notice]);
    expect([page.look(), kept()]).toEqual([GIVEN, [['7', 1000]]]);
    sendKudo.mockResolvedValueOnce('sent');
    await page.tap();
    expect(sendKudo).toHaveBeenCalledTimes(2);
    expect(kept()).toEqual([['7', 5000]]);
  });
});

test('two pages of one work share it: only one sends, and both fill', async () => {
  const answer = later();
  const [workPage, reader, another] = [open('7'), open(7, { remembered: true }), open('8')];
  await reader.tap();
  await workPage.tap();
  expect([workPage, reader, another].map(page => page.look())).toEqual([SENDING, SENDING, EMPTY]);
  // The next chapter comes before AO3 has answered.
  reader.close();
  const next = open('7', { remembered: true });
  expect(next.look()).toEqual(SENDING);
  await next.tap();
  await answer.arrives('sent');
  expect(sendKudo).toHaveBeenCalledTimes(1);
  expect([workPage, next, another].map(page => page.look())).toEqual([GIVEN, GIVEN, EMPTY]);
  expect(said()).toHaveLength(1);
});

test('one that is drawn just as the answer comes is not left busy', async () => {
  let arrive;
  sendKudo.mockReturnValueOnce(new Promise(resolve => { arrive = resolve; }));
  await open('7').tap();
  const looks = [];
  const Page = () => {
    looks.push(useKudos('7', kudos).sending);
    // It is on the screen, and its effects are still to come: outside of act() they have a turn of their own.
    useLayoutEffect(() => arrive('sent'), []);
    return null;
  };
  global.IS_REACT_ACT_ENVIRONMENT = false;
  const tree = create(<Page />);
  for (let turn = 0; turn < 50; turn += 1) await new Promise(setImmediate);
  tree.unmount();
  expect(looks).toEqual([true, false]);
});

test('one that is drawn while the history is still asked about earlier kudos fills too', async () => {
  sendKudo.mockResolvedValue('before');
  // The statements run in their order, when the test says so.
  const run = db.executeSql;
  const waiting = [];
  db.executeSql = (...statement) => new Promise(resolve => waiting.push(() => resolve(run(...statement))));
  const page = open('7');
  await page.tap();
  const next = open('7', { remembered: true });
  while (waiting.length > 0) await act(async () => waiting.shift()());
  expect([page, next].map(one => one.look())).toEqual([GIVEN, GIVEN]);
  expect(kept()).toEqual([['7', 5000]]);
});

test('an answer that never comes does not keep it busy for ever', async () => {
  jest.useFakeTimers({ doNotFake: ['Date'] });
  later();
  const page = open('7');
  await page.tap();
  await act(async () => jest.advanceTimersByTime(170 * 1000));
  expect(page.look()).toEqual(SENDING);
  await act(async () => jest.advanceTimersByTime(10 * 1000));
  expect(page.look()).toEqual(EMPTY);
  expect(said()).toEqual([['error', 'Error', 'Failed to send kudo. Please try again.']]);
  // They have got through all the same.
  sendKudo.mockResolvedValueOnce('before');
  await page.tap();
  expect(page.look()).toEqual(GIVEN);
});

test('a history that cannot be read or written takes nothing from the kudos', async () => {
  db.executeSql = async () => { throw new Error('database or disk is full'); };
  sendKudo.mockResolvedValue('sent');
  const page = open('7', { remembered: true });
  await settled();
  await page.tap();
  expect(page.look()).toEqual(GIVEN);
  expect(said()).toEqual([['success', 'Success', 'Kudo sent successfully!']]);
  kudos = undefined;
  const without = open('8', { remembered: true });
  await without.tap();
  expect(without.look()).toEqual(GIVEN);
});
