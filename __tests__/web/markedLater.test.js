// "Mark for later": the form comes from the page of the work.
jest.mock('react-native', () => ({ Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));
jest.mock('i18next', () => ({ t: key => key }));

import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import { markForLater } from '../../main/web/other/markedLater';
import { pacedFetch } from '../../main/web/pacedFetch';

// A form as Rails writes it (button_to): the hidden fields stand after the button, each form can have a token of its own.
const button = (action, token) =>
  `<form class="button_to" method="post" action="${action}"><input type="hidden" name="_method" value="patch" autocomplete="off" /><button type="submit">Do it</button><input type="hidden" name="authenticity_token" value="${token}" autocomplete="off" /></form>`;
const PAGE = button('/users/logout', 'ANOTHER') + button('/works/7/mark_for_later', 'a&#43;b&amp;c==') + button('/works/7/kudos', 'A THIRD');
// The page that AO3 goes on to, with what its layout says first on it.
const answer = (notices, link = '<a href="/users/logout">Log Out</a>') =>
  `<body>${link}<div id="main" class="works-show region" role="main">${notices}<div class="flash"></div><div id="workskin">A text.</div></div></body>`;
const ADDED = '<div class="flash notice">This work was added to your <a href="/users/someone/readings?show=to-read">Marked for Later list</a>.</div>';
// It leads back to the work, and from there to a chapter.
const BACK = 'https://archiveofourown.org/works/7/chapters/11';
const answered = (html, page = PAGE, url = BACK) => {
  pacedFetch.mockReset();
  pacedFetch
    .mockResolvedValueOnce({ ok: true, status: 200, text: async () => page })
    .mockResolvedValueOnce({ ok: true, status: 200, url, text: async () => html });
  return markForLater({ id: 7 });
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('asks for the work itself, not for the notice before one for adults', async () => {
  await answered(answer(ADDED));
  const [[page], [form, sent]] = pacedFetch.mock.calls;
  expect(page).toBe('https://archiveofourown.org/works/7?view_adult=true');
  expect(form).toBe('https://archiveofourown.org/works/7/mark_for_later');
  expect(sent.headers.Referer).toBe('https://archiveofourown.org/works/7');
});

test('is done where AO3 says so, and where it says nothing', async () => {
  expect(await answered(answer(ADDED))).toBe(true);
  expect(await answered(answer(''))).toBe(true);
  // Words of the author, in a box like AO3's own.
  expect(await answered(answer('').replace('A text.', '<div class="flash error">You have been suspended.</div>'))).toBe(true);
});

test('is done where AO3 says so on another page than that of the work', async () => {
  expect(await answered(answer(ADDED), PAGE, 'https://archiveofourown.org/')).toBe(true);
});

// AO3 does nothing for a form that is not of the session, and the page that says so has status 200 like any other.
test.each([
  ['that the session has expired', answer('').replace('A text.', '<h2 class="heading">Session Expired</h2>'), 'https://archiveofourown.org/auth_error',
    'No page of the work after a mark for later'],
  ['something of a Wi-Fi network, at the address that was asked', '<h1>Welcome to the hotel</h1>', 'https://archiveofourown.org/works/7/mark_for_later',
    'ao3_page_unknown'],
  ['something of a Wi-Fi network, at an address of its own', '<h1>Welcome to the hotel</h1>', 'https://hotel.example/?to=https://archiveofourown.org/works/7/mark_for_later',
    'ao3_page_unknown'],
])('is not done where another page says %s', async (_name, html, url, says) => {
  const error = await answered(html, PAGE, url).catch(e => e);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(Ao3Refusal);
  expect(error.message).toBe(says);
});

test("what AO3 has refused is not done, and AO3's words say why", async () => {
  const refused = html => answered(html).catch(error => error);
  const suspended = await refused(answer('<div class="flash error">Your account has been suspended. Please <a href="/abuse_reports/new">contact Policy &amp; Abuse</a>.</div>'));
  expect(suspended).toBeInstanceOf(Ao3Refusal);
  expect(suspended.message).toBe('Your account has been suspended. Please contact Policy & Abuse.');
  expect((await refused(answer('', '<a href="/users/login">Log In</a>'))).message).toBe('ao3_log_in_first');
  // It is no fault of the app.
  expect(console.error).not.toHaveBeenCalled();
});

test('goes with the token of its own form, wherever that stands in it', async () => {
  const tokenFrom = async page => {
    await answered(answer(ADDED), page);
    return pacedFetch.mock.calls[1][1].body.get('authenticity_token');
  };
  expect(await tokenFrom(PAGE)).toBe('a+b&c==');
  const turned = '<form action="/works/7/mark_for_later" method="post"><input value="TOKEN" type="hidden" name="authenticity_token"></form>';
  expect(await tokenFrom(button('/users/logout', 'ANOTHER') + turned)).toBe('TOKEN');
});

describe("where AO3's limit on requests falls", () => {
  const MARK = 'https://archiveofourown.org/works/7/mark_for_later';
  const limit = landedOn => Object.assign(new RateLimitedError(5000, MARK), { landedOn });
  const limited = landedOn => {
    pacedFetch.mockReset();
    pacedFetch
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => PAGE })
      .mockRejectedValueOnce(limit(landedOn));
    return markForLater({ id: 7 });
  };

  test('on the page after it, the work is marked: AO3 has led back to it', async () => {
    for (const url of [BACK, 'https://archiveofourown.org/works/7']) expect(await limited(url)).toBe(true);
    expect(console.error).not.toHaveBeenCalled();
  });

  test.each([
    ['on the mark itself', MARK],
    ['before it went out', undefined],
    ['on the page for logging in', 'https://archiveofourown.org/users/login'],
    ['on another work', 'https://archiveofourown.org/works/71'],
  ])('%s, it is not', async (_name, landedOn) => {
    await expect(limited(landedOn)).rejects.toBeInstanceOf(RateLimitedError);
  });

  test('on the page of the work that is asked for first, nothing is sent', async () => {
    pacedFetch.mockReset();
    pacedFetch.mockRejectedValueOnce(limit(BACK));
    await expect(markForLater({ id: 7 })).rejects.toBeInstanceOf(RateLimitedError);
    expect(pacedFetch).toHaveBeenCalledTimes(1);
  });
});

describe('where AO3 answers with a server error', () => {
  const failed = (status, url) => {
    pacedFetch.mockReset();
    pacedFetch
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => PAGE })
      .mockResolvedValueOnce({ ok: false, status, statusText: 'Bad Gateway', url, text: async () => '<div id="main" class="system errors error-502 region"></div>' });
    return markForLater({ id: 7 });
  };

  test('on the page after the mark, the work is marked: AO3 has led back to it', async () => {
    for (const url of [BACK, 'https://archiveofourown.org/works/7']) {
      for (const status of [500, 502, 503, 520]) expect(await failed(status, url)).toBe(true);
    }
    expect(console.error).not.toHaveBeenCalled();
  });

  test.each([
    ['on the mark itself', 'https://archiveofourown.org/works/7/mark_for_later'],
    ['after it has given up on it', 'https://archiveofourown.org/timeout_error'],
    ['on the page for logging in', 'https://archiveofourown.org/users/login?return_to=%2Fworks%2F7'],
    ['on another work', 'https://archiveofourown.org/works/71'],
    ['at no address', undefined],
  ])('%s, it is not', async (_name, url) => {
    await expect(failed(502, url)).rejects.toThrow('502');
  });
});

describe('a page of the work without the form', () => {
  const without = async page => {
    const error = await answered(answer(ADDED), page).catch(e => e);
    // Nothing is sent.
    expect(pacedFetch).toHaveBeenCalledTimes(1);
    return { refused: error instanceof Ao3Refusal, says: error.message };
  };
  const READ = button('/works/7/mark_as_read', 'TOKEN');

  test('has the one for "Mark as Read" if the work is marked already', async () => {
    expect(await without(answer('') + READ)).toEqual({ refused: true, says: 'component_quick_actions_toast_mark_later_exists' });
    expect(console.error).not.toHaveBeenCalled();
  });

  test('says itself why, if nobody is logged in or AO3 has something against it', async () => {
    expect(await without(answer('', '<a href="/users/login">Log In</a>'))).toEqual({ refused: true, says: 'ao3_log_in_first' });
    expect(await without(answer('<div class="flash error">Not now.</div>') + READ)).toEqual({ refused: true, says: 'Not now.' });
  });

  test.each([
    ["none at all, as on the reader's own work", ''],
    ['that of another work', button('/works/77/mark_as_read', 'T') + button('/works/77/mark_for_later', 'T')],
    ['the address in the text only', '<p>action="/works/7/mark_as_read" action="/works/7/mark_for_later"</p>'],
  ])('is an error otherwise: %s', async (_name, rest) => {
    expect(await without(answer('') + rest)).toEqual({ refused: false, says: 'Mark for later form not found' });
  });
});

describe('an answer that is not the page of the work', () => {
  const instead = async (status, html, headers = {}) => {
    pacedFetch.mockReset();
    pacedFetch.mockResolvedValue({ ok: status < 400, status, headers: new Headers(headers), text: async () => html });
    const error = await markForLater({ id: 7 }).catch(e => e);
    expect(pacedFetch).toHaveBeenCalledTimes(1);
    return { refused: error instanceof Ao3Refusal, says: error.message };
  };
  const SIGNED_OUT = '<a href="/users/login">Log In</a>';
  const CHECK = '<title>Just a moment...</title><script>window._cf_chl_opt = {};</script>';
  const BLOCK = '<title>Attention Required! | Cloudflare</title><div id="cf-error-details"></div>';

  test.each([['', undefined], [', to one who is not logged in', SIGNED_OUT]])('a work that is gone is called so%s', async (_who, link) => {
    expect(await instead(404, answer('', link))).toEqual({ refused: true, says: 'screen_work_not_found' });
    expect(console.error).not.toHaveBeenCalled();
  });

  test.each([
    ['403', 403, CHECK],
    ['503', 503, CHECK],
    ['200', 200, CHECK],
    ['403 that blocks', 403, BLOCK],
    ['403 with its header alone', 403, '', { 'cf-mitigated': 'challenge' }],
  ])('a bot check is called so: %s', async (_name, status, html, headers = {}) => {
    expect(await instead(status, html, headers)).toEqual({ refused: true, says: 'ao3_block_title' });
  });

  test('a page of a Wi-Fi network is no missing work', async () => {
    expect(await instead(200, '<form action="/portal">Welcome</form>')).toEqual({ refused: false, says: 'ao3_page_unknown' });
    expect(await instead(404, '<h1>Not Found</h1>')).toEqual({ refused: false, says: 'No page of the work, status: 404' });
  });

  // Its page looks signed out to everybody, and the login would not help.
  test.each([500, 502, 503])('a fault of AO3 is no reason to log in: %s', async status => {
    expect(await instead(status, answer('', SIGNED_OUT))).toEqual({ refused: false, says: `No page of the work, status: ${status}` });
  });
});
