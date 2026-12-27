// A bookmark is public only when the reader says so.
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));

import { bookmark, bookmarkFormFields, fetchBookmarks } from '../../main/web/other/bookmarks';
import { askBookmarkVisibility } from '../../main/web/other/bookmarkVisibility';
import { pacedFetch } from '../../main/web/pacedFetch';
import getUrl from '../../main/web/requestManager';

// AO3's page with the form for a new bookmark, as Rails writes it (_bookmark_form.html.erb). The form that logs
// out stands above it, with a token of its own.
const formPage = (pseud, token = 'TOKEN') => `<!DOCTYPE html><html lang="en"><body class="logged-in">
  <form class="button_to" method="post" action="/users/logout"><input type="hidden" name="_method" value="delete" autocomplete="off" />
  <button type="submit">Log Out</button><input type="hidden" name="authenticity_token" value="ANOTHER" autocomplete="off" /></form>
  <a href="/users/logout">Log Out</a>
  <div id="main" class="bookmarks-new region" role="main"><div class="flash"></div>
  <h2 class="heading">New bookmark for <a href="/works/7">Tea &amp; Sympathy</a></h2>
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
