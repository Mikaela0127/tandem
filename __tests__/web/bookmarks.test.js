// A bookmark is public only when the reader says so.
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));

import { RateLimitedError } from '../../main/web/ao3Pace';
import { Ao3Refusal } from '../../main/web/other/ao3Answer';
import { bookmark, bookmarkFormFields, fetchBookmarks } from '../../main/web/other/bookmarks';
import { askBookmarkVisibility } from '../../main/web/other/bookmarkVisibility';
import { pacedFetch } from '../../main/web/pacedFetch';
import getUrl from '../../main/web/requestManager';

// AO3's page with the form for a new bookmark, as Rails writes it (_bookmark_form.html.erb). The form that logs
// out stands above it, with a token of its own.
const formPage = (pseud, token = 'TOKEN', reasons = []) => `<!DOCTYPE html><html lang="en"><body class="logged-in">
  <form class="button_to" method="post" action="/users/logout"><input type="hidden" name="_method" value="delete" autocomplete="off" />
  <button type="submit">Log Out</button><input type="hidden" name="authenticity_token" value="ANOTHER" autocomplete="off" /></form>
  <a href="/users/logout">Log Out</a>
  <div id="main" class="bookmarks-new region" role="main"><div class="flash"></div>
  <h2 class="heading">New bookmark for <a href="/works/7">Tea &amp; Sympathy</a></h2>
  ${reasons.length ? `<div id="error" class="error"><h4>Sorry! We couldn&#39;t save this bookmark because:</h4><ul>${reasons.map(r => `<li>${r}</li>`).join('\n')}</ul></div>` : ''}
  <div class="post bookmark" id="bookmark-form"><h3 class="landmark heading">Bookmark</h3>
  <form action="/works/7/bookmarks" accept-charset="UTF-8" method="post"><input type="hidden" name="authenticity_token" value="${token}" autocomplete="off" />
  <fieldset><legend>Bookmark</legend><h4 class="heading">${pseud} save a bookmark!</h4>
  <textarea rows="4" id="bookmark_notes" name="bookmark[bookmarker_notes]"></textarea>
  <input name="bookmark[private]" type="hidden" value="0" autocomplete="off" /><input type="checkbox" value="1" name="bookmark[private]" id="bookmark_private" />
  <input type="submit" name="commit" value="Create" /></fieldset></form></div></div></body></html>`;
const ONE_PSEUD =
  '<span class="byline">someone, <input value="42" autocomplete="off" type="hidden" name="bookmark[pseud_id]" id="bookmark_pseud_id" /></span>';
const choice = options =>
  `<select name="bookmark[pseud_id]" id="bookmark_pseud_id" title="choose pseud">${options.join('\n')}</select>`;

describe('bookmarkFormFields', () => {
  test('private sends bookmark[private]=1, public 0; unsaid is private', () => {
    expect(bookmarkFormFields('T', '1', { isPrivate: true })).toContainEqual(['bookmark[private]', '1']);
    expect(bookmarkFormFields('T', '1', { isPrivate: false })).toContainEqual(['bookmark[private]', '0']);
    expect(bookmarkFormFields('T', '1')).toContainEqual(['bookmark[private]', '1']);
  });
});

// Any other of AO3's pages, with what its layout says first on it.
const otherPage = (notices, { loggedIn = true, body = '' } = {}) => `<!DOCTYPE html><html lang="en"><body class="logged-in">
  <ul class="user navigation actions">${loggedIn ? '<li><a href="/users/logout">Log Out</a></li>' : '<li><a href="/users/login">Log In</a></li>'}</ul>
  <div id="main" class="region" role="main">
  ${notices}
  <div class="flash"></div>
  ${body}</div></body></html>`;
const LOGIN_PAGE = otherPage(
  '<div class="flash error">Sorry, you don&#39;t have permission to access the page you were trying to reach. Please log in.</div>',
  { loggedIn: false, body: '<div id="loginform"><form id="new_user" action="/users/login?return_to=x" method="post"></form></div>' },
);

describe('bookmark', () => {
  const posted = async (options, page = formPage(ONE_PSEUD)) => {
    pacedFetch.mockReset();
    pacedFetch
      .mockResolvedValueOnce({ ok: true, status: 200, url: 'https://archiveofourown.org/works/7/bookmarks/new', text: async () => page })
      .mockResolvedValueOnce({ ok: true, status: 200, url: 'https://archiveofourown.org/bookmarks/12' });
    await bookmark({ id: 7 }, options);
    return pacedFetch.mock.calls[1][1].body;
  };
  const pseudOf = async pseud => (await posted({}, formPage(pseud))).get('bookmark[pseud_id]');

  test('posts what the reader chose', async () => {
    expect((await posted({ isPrivate: false })).get('bookmark[private]')).toBe('0');
    expect((await posted({ isPrivate: true })).get('bookmark[private]')).toBe('1');
  });

  test('a caller that does not say gets a private bookmark', async () => {
    expect((await posted()).get('bookmark[private]')).toBe('1');
  });

  test('is made by the only pseud, or by the one that AO3 has chosen among several', async () => {
    expect(await pseudOf(ONE_PSEUD)).toBe('42');
    expect(await pseudOf(choice([
      '<option value="41">old name</option>',
      '<option selected="selected" value="43">someone</option>',
      '<option value="44">somebody</option>',
    ]))).toBe('43');
    expect(await pseudOf(choice(['<option value="41">old name</option>', '<option value="43" selected="selected">someone</option>']))).toBe('43');
  });

  test('of several pseuds without a chosen one the first counts, as in a browser', async () => {
    expect(await pseudOf(choice(['<option value="41">old name</option>', '<option value="43">someone</option>']))).toBe('41');
  });

  test('goes with the token of its own form, as it is meant', async () => {
    const body = await posted({}, formPage(ONE_PSEUD, 'a&#43;b&amp;c=='));
    expect(body.get('authenticity_token')).toBe('a+b&c==');
  });
});

describe("AO3's answer to a bookmark", () => {
  const NEW = 'https://archiveofourown.org/works/7/bookmarks/new';
  const POSTED = 'https://archiveofourown.org/works/7/bookmarks';
  const page = (url, html, status = 200) => ({ ok: status < 300, status, url, text: async () => html });
  // What the reader gets to hear once AO3 has answered with these pages.
  const outcome = async (...pages) => {
    pacedFetch.mockReset();
    pages.forEach(one => pacedFetch.mockResolvedValueOnce(one));
    return bookmark({ id: 7 }, {}).then(
      made => ({ made }),
      error => ({ refused: error instanceof Ao3Refusal, says: error.message }),
    );
  };
  const answered = answer => outcome(page(NEW, formPage(ONE_PSEUD)), answer);

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    console.log.mockRestore();
    console.error.mockRestore();
  });

  test('the page of the new bookmark means that it is there, also where that page itself does not load', async () => {
    const own = 'https://archiveofourown.org/bookmarks/1234';
    expect(await answered(page(own, otherPage('<div class="flash notice">Bookmark was successfully created.</div>')))).toEqual({ made: true });
    expect(await answered(page(own, 'Bad gateway', 502))).toEqual({ made: true });
  });

  test("so it does where that page is one too many for AO3's limit, but not where the bookmark is", async () => {
    const limited = async landedOn => {
      const error = Object.assign(new RateLimitedError(5000, POSTED), { landedOn });
      pacedFetch.mockReset();
      pacedFetch.mockResolvedValueOnce(page(NEW, formPage(ONE_PSEUD))).mockRejectedValueOnce(error);
      return bookmark({ id: 7 }, {}).then(made => ({ made }), thrown => ({ same: thrown === error }));
    };
    expect(await limited('https://archiveofourown.org/bookmarks/1234')).toEqual({ made: true });
    expect(await limited(POSTED)).toEqual({ same: true });
    // During a pause nothing is sent.
    expect(await limited(undefined)).toEqual({ same: true });
  });

  test('the form again, with "already bookmarked" above it, is said in words of the app', async () => {
    const again = formPage(ONE_PSEUD, 'TOKEN', ['You have already bookmarked that.']);
    expect(await answered(page(POSTED, again))).toEqual({ refused: true, says: 'component_quick_actions_toast_bookmark_exists' });
    // It is no fault of the app.
    expect(console.error).not.toHaveBeenCalled();
  });

  test("any other reason is said in AO3's words", async () => {
    const again = formPage(ONE_PSEUD, 'TOKEN', ['Notes must be less than 5,000 characters &amp; no more.', 'Pseud can&#39;t be blank']);
    expect(await answered(page(POSTED, again))).toEqual({
      refused: true,
      says: "Notes must be less than 5,000 characters & no more.\nPseud can't be blank",
    });
  });

  test.each([
    ['a suspended account', '<div class="flash error">Your account has been suspended until <abbr title="Tuesday">Tue</abbr> 05 Jan 2027.\n You may <a href="/abuse_reports/new">contact Policy &amp; Abuse</a>.</div>',
      'Your account has been suspended until Tue 05 Jan 2027. You may contact Policy & Abuse.'],
    ['several things at once', '<div class="flash error"><ul><li>One.</li>\n<li>Two.</li></ul></div>', 'One. Two.'],
  ])('so is what stands above the page that AO3 leads to: %s', async (_name, notice, says) => {
    const dashboard = page('https://archiveofourown.org/users/someone', otherPage(notice));
    expect(await answered(dashboard)).toEqual({ refused: true, says });
    // It can come in place of the form, too.
    expect(await outcome(dashboard)).toEqual({ refused: true, says });
    expect(pacedFetch).toHaveBeenCalledTimes(1);
  });

  test('the login page, in place of the form or after it, means that nobody is logged in', async () => {
    const login = page('https://archiveofourown.org/users/login?return_to=%2Fworks%2F7%2Fbookmarks%2Fnew', LOGIN_PAGE);
    expect(await outcome(login)).toEqual({ refused: true, says: 'ao3_log_in_first' });
    expect(pacedFetch).toHaveBeenCalledTimes(1);
    expect(await answered(login)).toEqual({ refused: true, says: 'ao3_log_in_first' });
  });

  test('a page that gives no reason is no success', async () => {
    const hotel = '<html><body><h1>Welcome to the hotel</h1></body></html>';
    expect(await outcome(page(NEW, hotel))).toEqual({ refused: false, says: 'ao3_page_unknown' });
    expect(await answered(page(POSTED, hotel))).toEqual({ refused: false, says: 'ao3_page_unknown' });
    const ofAo3 = { refused: false, says: 'component_quick_actions_toast_bookmark_failed_sub' };
    expect(await answered(page(POSTED, formPage(ONE_PSEUD)))).toEqual(ofAo3);
    expect(await answered(page('https://archiveofourown.org/auth_error', otherPage('', { body: '<h2 class="heading">Session Expired</h2>' })))).toEqual(ofAo3);
    expect((await outcome(page(NEW, 'Error 404', 404))).says).toContain('404');
    expect((await answered(page(POSTED, 'Error 503', 503))).says).toContain('503');
  });
});

describe('askBookmarkVisibility', () => {
  const press = async label => {
    const alert = jest.fn();
    const answer = askBookmarkVisibility({ alert, t: key => key });
    const [title, body, buttons] = alert.mock.calls[0];
    expect(title).toBe('bookmark_visibility_title');
    expect(body).toBe('bookmark_visibility_body');
    buttons.find(b => b.text === label).onPress();
    return answer;
  };

  test('each button answers', async () => {
    await expect(press('bookmark_visibility_public')).resolves.toEqual({ isPrivate: false });
    await expect(press('bookmark_visibility_private')).resolves.toEqual({ isPrivate: true });
    await expect(press('general_cancel')).resolves.toBeNull();
  });

  test('can wait before asking (iOS, for a closing Modal)', async () => {
    const alert = jest.fn();
    const answer = askBookmarkVisibility({ alert, t: key => key, delayMs: 5 });
    expect(alert).not.toHaveBeenCalled();
    await new Promise(r => setTimeout(r, 20));
    alert.mock.calls[0][2][2].onPress();
    await expect(answer).resolves.toEqual({ isPrivate: true });
  });

  test('dismissing the dialog cancels', async () => {
    const alert = jest.fn();
    const answer = askBookmarkVisibility({ alert, t: key => key });
    alert.mock.calls[0][3].onDismiss();
    await expect(answer).resolves.toBeNull();
  });
});

describe('fetchBookmarks', () => {
  const PAGES = '<ol class="pagination actions" role="navigation"><li>1</li><li>2</li></ol>';
  const list = ids =>
    `<ol class="bookmark index group">${ids.map(id => `<li id="bookmark_${id}0" class="bookmark blurb group work-${id}"><h4 class="heading"><a href="/works/${id}">Title</a></h4><ul><li>tag</li></ul></li>`).join('')}</ol>`;
  const found = async body => {
    getUrl.mockResolvedValueOnce(`<html><body><div id="main">${body}</div></body></html>`);
    return (await fetchBookmarks(1, 'someone')).works.map(({ id }) => id);
  };

  test('a reader without bookmarks has an empty list, not an error', async () => {
    expect(await found(list([]))).toEqual([]);
    expect(await found('<p>No bookmarks</p>')).toEqual([]);
  });

  test('finds the bookmarks with and without page links above them', async () => {
    expect(await found(list([7, 8]))).toEqual(['7', '8']);
    expect(await found(PAGES + list([7, 8]) + PAGES)).toEqual(['7', '8']);
  });
});
