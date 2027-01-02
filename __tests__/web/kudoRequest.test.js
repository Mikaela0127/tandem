// What a kudo is sent with, and what AO3 answers. No request goes to AO3.
import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import sendKudo, { isLoggedIn } from '../../main/web/other/kudoRequest';
import { getCredsToken, getLastLogin } from '../../main/storage/Credentials';
import { fetchKudoAuthenticityToken } from '../../main/web/account/fetchAuthenticityToken';
import { pacedFetch } from '../../main/web/pacedFetch';

jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('../../main/web/userAgent', () => ({ AO3_USER_AGENT: 'test' }));
jest.mock('../../main/web/account/fetchAuthenticityToken', () => ({ fetchKudoAuthenticityToken: jest.fn(async () => 'form token') }));
jest.mock('../../main/storage/Credentials', () => ({ getCredsToken: jest.fn(), getLastLogin: jest.fn() }));

// The page of a work as AO3 sends it after kudos: its notice stands under the text, at the kudos.
const workPage = (notice, text = 'A text.') => `<!DOCTYPE html><body class="logged-in"><div id="main" class="chapters-show region" role="main">
  <div class="flash"></div><div class="work"><div id="workskin">${text}</div></div>
  <div id="feedback" class="feedback"><ul class="actions" role="navigation"><li>Kudos</li></ul>
  <div id="kudos_message"></div>
  ${notice}
  <h3 class="landmark heading">Kudos</h3><div id="kudos"></div><div id="comments_placeholder"></div></div></div></body>`;
const THANKS = '<div class="flash kudos_notice">Thank you for leaving kudos!</div>';
const ALREADY = '<div class="flash kudos_error">You have already left kudos here. :)</div>';
const HERE = 'https://archiveofourown.org/works/7/chapters/11#kudos_message';
const answered = (html, url = HERE) => {
  pacedFetch.mockResolvedValue({ ok: true, status: 200, url, text: async () => html });
  return sendKudo('7');
};

beforeEach(() => {
  jest.clearAllMocks();
  ['log', 'warn', 'error'].forEach(kind => jest.spyOn(console, kind).mockImplementation(() => {}));
});
afterEach(() => ['log', 'warn', 'error'].forEach(kind => console[kind].mockRestore()));

const headers = async token => {
  getCredsToken.mockResolvedValue(token);
  expect(await answered(workPage(THANKS))).toBe('sent');
  return pacedFetch.mock.calls[0][1].headers;
};

test('with a login the session goes along', async () => {
  expect((await headers('made up')).Cookie).toBe('user_credentials=1; _otwarchive_session=made up');
});

test('without one the cookies that the system adds are the only ones', async () => {
  expect(await headers(null)).not.toHaveProperty('Cookie');
});

test('kudos that are meant for an account are not sent where the page of the work is for a guest', async () => {
  expect(await isLoggedIn()).toBe(false);
  getLastLogin.mockResolvedValue('2026-12-27T00:00:00.000Z');
  expect(await isLoggedIn()).toBe(true);
  fetchKudoAuthenticityToken.mockRejectedValueOnce(new Error('for a guest'));
  await expect(sendKudo('7', { asMember: true })).rejects.toThrow('for a guest');
  expect(fetchKudoAuthenticityToken.mock.calls).toEqual([['7', { asMember: true }]]);
  expect(pacedFetch).not.toHaveBeenCalled();
});

test('whoever has logged in on this phone leaves them with the name, or none where the login has ended', async () => {
  getLastLogin.mockResolvedValue('2026-12-27T00:00:00.000Z');
  fetchKudoAuthenticityToken.mockRejectedValueOnce(new Ao3Refusal('Please log in.'));
  await expect(sendKudo('7')).rejects.toThrow('Please log in.');
  expect(pacedFetch).not.toHaveBeenCalled();
  expect(await answered(workPage(THANKS))).toBe('sent');
  // Guests may leave some, too.
  getLastLogin.mockResolvedValue(null);
  expect(await answered(workPage(THANKS))).toBe('sent');
  expect(fetchKudoAuthenticityToken.mock.calls).toEqual([true, true, false].map(asMember => ['7', { asMember }]));
});

describe("where AO3's limit on requests falls", () => {
  const limited = landedOn => {
    pacedFetch.mockRejectedValue(Object.assign(new RateLimitedError(5000, 'https://archiveofourown.org/kudos'), { landedOn }));
    return sendKudo('7');
  };

  // It leads back there from kudos that it has already, too.
  test('on the page of the work, they are on the work, and whether they are new is not known', async () => {
    for (const url of [HERE, 'https://archiveofourown.org/works/7', 'https://archiveofourown.org/works/7#kudos_message']) {
      expect(await limited(url)).toBe('given');
    }
    expect(console.error).not.toHaveBeenCalled();
  });

  test.each([
    ['on the kudos themselves', 'https://archiveofourown.org/kudos'],
    ['before they went out', undefined],
    ['on the page of a suspended reader', 'https://archiveofourown.org/users/someone'],
    ['on another work', 'https://archiveofourown.org/works/71'],
  ])('%s, they are not given', async (_name, landedOn) => {
    await expect(limited(landedOn)).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('where AO3 answers with a server error', () => {
  const failed = (status, url) => {
    pacedFetch.mockResolvedValue({ ok: false, status, statusText: 'Bad Gateway', url, text: async () => '<div id="main" class="system errors error-502 region"></div>' });
    return sendKudo('7');
  };

  // It leads back there only once it has the kudos, or has them already.
  test('on the page of the work, they are on the work, and whether they are new is not known', async () => {
    for (const url of [HERE, 'https://archiveofourown.org/works/7#kudos_message']) {
      for (const status of [500, 502, 503, 520]) expect(await failed(status, url)).toBe('given');
    }
    expect(console.error).not.toHaveBeenCalled();
  });

  test.each([
    ['on the kudos themselves', 'https://archiveofourown.org/kudos'],
    ['after it has given up on them', 'https://archiveofourown.org/timeout_error'],
    ['on the page of a suspended reader', 'https://archiveofourown.org/users/someone'],
    ['on another work', 'https://archiveofourown.org/works/71'],
    ['at no address', undefined],
  ])('%s, they are not given', async (_name, url) => {
    await expect(failed(502, url)).rejects.toThrow('502');
  });
});

test('kudos that were given before are told from new ones', async () => {
  expect(await answered(workPage(ALREADY))).toBe('before');
  expect(await answered(workPage(THANKS))).toBe('sent');
  // Words and boxes of the author are not AO3's.
  expect(await answered(workPage(THANKS, `You have already left kudos here. ${ALREADY}`))).toBe('sent');
});

test('so it is after a page of the work without a word about them, as the notice before one for adults', async () => {
  const adult = '<body><div id="main" class="works-show region" role="main"><div class="flash"></div><p class="caution notice">This work could have adult content.</p></div></body>';
  expect(await answered(adult, 'https://archiveofourown.org/works/7#kudos_message')).toBe('given');
  expect(await answered(workPage(''))).toBe('given');
});

test.each([
  ['at the kudos', workPage('<div class="flash kudos_error">You can&#39;t leave kudos on your own work.</div>'), HERE,
    "You can't leave kudos on your own work."],
  ['on the page of a suspended reader', '<body><div id="main" class="users-show" role="main"><div class="flash error">Your account has been suspended. You may <a href="/abuse_reports/new">contact Policy &amp; Abuse</a>.</div>\n<div class="flash"></div></div></body>',
    'https://archiveofourown.org/users/someone', 'Your account has been suspended. You may contact Policy & Abuse.'],
])("kudos that AO3 refuses are not given, and AO3's words say why: %s", async (_place, html, url, words) => {
  const refusal = await answered(html, url).catch(error => error);
  expect(refusal).toBeInstanceOf(Ao3Refusal);
  expect(refusal.message).toBe(words);
  // It is no fault of the app.
  expect(console.error).not.toHaveBeenCalled();
});

test('any other page is no success', async () => {
  expect(await answered('<h1>Welcome to the hotel</h1>', 'https://hotel.example/')).toBe(false);
  expect(await answered('<body><div id="main"><div class="flash"></div><h2 class="heading">Session Expired</h2></div></body>', 'https://archiveofourown.org/auth_error')).toBe(false);
  pacedFetch.mockResolvedValue({ ok: false, status: 502, statusText: 'Bad Gateway' });
  await expect(sendKudo('7')).rejects.toThrow('502');
});
