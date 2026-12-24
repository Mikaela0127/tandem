// A bookmark is public only when the reader says so.
jest.mock('react-native', () => ({ Alert: { alert: jest.fn() }, Platform: { OS: 'android', constants: { Release: '16' } } }));
jest.mock('i18next', () => ({ t: key => key }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('../../main/storage/Credentials', () => ({ getUsername: jest.fn() }));
jest.mock('../../main/web/browse/fetchWorks', () => ({ parseWorkElements: jest.fn() }));
jest.mock('../../main/web/requestManager', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../../main/web/pacedFetch', () => ({ pacedFetch: jest.fn() }));

import { bookmark, bookmarkFormFields, fetchBookmarks } from '../../main/web/other/bookmarks';
import { askBookmarkVisibility } from '../../main/web/other/bookmarkVisibility';
import { pacedFetch } from '../../main/web/pacedFetch';
import getUrl from '../../main/web/requestManager';
import { parseWorkElements } from '../../main/web/browse/fetchWorks';

const NEW_BOOKMARK_PAGE =
  '<form><input name="authenticity_token" value="TOKEN" /><input type="hidden" name="bookmark[pseud_id]" value="42" /></form>';

describe('bookmarkFormFields', () => {
  test('private sends bookmark[private]=1, public 0; unsaid is private', () => {
    expect(bookmarkFormFields('T', '1', { isPrivate: true })).toContainEqual(['bookmark[private]', '1']);
    expect(bookmarkFormFields('T', '1', { isPrivate: false })).toContainEqual(['bookmark[private]', '0']);
    expect(bookmarkFormFields('T', '1')).toContainEqual(['bookmark[private]', '1']);
  });
});

describe('bookmark', () => {
  const posted = async options => {
    pacedFetch.mockReset();
    pacedFetch
      .mockResolvedValueOnce({ text: async () => NEW_BOOKMARK_PAGE })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    await bookmark({ id: 7 }, options);
    return pacedFetch.mock.calls[1][1].body;
  };

  test('posts what the reader chose', async () => {
    expect((await posted({ isPrivate: false })).get('bookmark[private]')).toBe('0');
    expect((await posted({ isPrivate: true })).get('bookmark[private]')).toBe('1');
  });

  test('a caller that does not say gets a private bookmark', async () => {
    expect((await posted()).get('bookmark[private]')).toBe('1');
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
    `<ol class="bookmark index group">${ids.map(id => `<li id="bookmark_${id}" class="bookmark blurb group work-${id}"><ul><li>tag</li></ul></li>`).join('')}</ol>`;
  const found = async body => {
    getUrl.mockResolvedValueOnce(`<html><body><div id="main">${body}</div></body></html>`);
    parseWorkElements.mockImplementationOnce(items => items.map(item => item.getAttribute('id')));
    return fetchBookmarks(1, 'someone');
  };

  test('a reader without bookmarks has an empty list, not an error', async () => {
    expect(await found(list([]))).toEqual([]);
    expect(await found('<p>No bookmarks</p>')).toEqual([]);
  });

  test('finds the bookmarks with and without page links above them', async () => {
    expect(await found(list([7, 8]))).toEqual(['bookmark_7', 'bookmark_8']);
    expect(await found(PAGES + list([7, 8]) + PAGES)).toEqual(['bookmark_7', 'bookmark_8']);
  });
});
