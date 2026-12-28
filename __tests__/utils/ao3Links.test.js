// Which links of a chapter open a page of the app. What it does not take opens in the browser.
import { ao3Link } from '../../main/utils/ao3Links';

const on = path => ao3Link(`https://archiveofourown.org${path}`);

describe('opens in the app', () => {
  test.each([
    ['a work', '/works/123', { work: '123' }],
    ['one from a collection', '/collections/winter_2026/works/123', { work: '123' }],
    ['a chapter of a work', '/works/123/chapters/456', { work: '123', chapter: '456' }],
    ['a chapter alone', '/chapters/456', { chapter: '456' }],
    ['a user', '/users/night_ferry', { user: 'night_ferry' }],
    ['a user by the pseud of the same name', '/users/night_ferry/pseuds/night_ferry', { user: 'night_ferry' }],
    // As AO3 writes it in a byline, which the profile page takes.
    ['a pseud', '/users/nightferry/pseuds/Tea-time%20Two', { user: 'Tea-time Two (nightferry)' }],
    ['a pseud in another script', '/users/nightferry/pseuds/%E4%BD%90%E3%80%85%E6%9C%A8', { user: '佐々木 (nightferry)' }],
  ])('%s: %s', (_, path, page) => {
    expect(on(path)).toEqual(page);
    // Whatever comes after the address itself.
    for (const more of ['/', '?view_adult=true', '#workskin', '/?view_full_work=true&style=creator#main']) {
      expect(on(path + more)).toEqual(page);
    }
  });

  // From PERMITTED_HOSTS in AO3's config.yml.
  test.each([
    'archiveofourown.org', 'archiveofourown.com', 'archiveofourown.net', 'ao3.org',
    'www.archiveofourown.org', 'www.archiveofourown.com', 'www.archiveofourown.net', 'www.ao3.org',
    'insecure.archiveofourown.org', 'secure.archiveofourown.org', 'WWW.ArchiveOfOurOwn.org',
  ])('under every name of AO3, with and without a secure connection: %s', host => {
    expect(ao3Link(`https://${host}/works/1`)).toEqual({ work: '1' });
    expect(ao3Link(`HTTP://${host}/works/1`)).toEqual({ work: '1' });
  });
});

describe('opens in the browser', () => {
  test.each([
    // Of a work, but not the work.
    '/works/1/bookmarks', '/works/1/comments', '/works/1/navigate', '/works/1/kudos', '/works/1/chapters',
    '/works/1/chapters/new', '/works/1/chapters/2/comments', '/chapters/2/comments', '/works/1/comments/3',
    '/collections/tea/works', '/collections/tea', '/collections/tea/works/1/chapters/2', '/collections/a/b/works/1',
    // No work.
    '/works', '/works/', '/works/new', '/works/search', '/works/search?work_search[query]=1', '/works?user_id=1', '/chapters',
    '/series/77', '/tags/Fluff/works', '/external_works/31', '/downloads/1/work.epub', '/comments/1', '/bookmarks/1', '/', '',
    // The number is not one.
    '/works/1.html', '/works/1a', '/works/01', '/works/0', '/works/-1', '/works/1%32', '/works/1234567890123456', '/works/１',
    '/works//1', '//works/1', '/works/1//', '/Works/1', '/works/1/Chapters/2', '/works/1;x', '/works/ 1',
    // Below a profile, and what AO3 keeps where names stand.
    '/users', '/users/', '/users/ferry/works', '/users/ferry/profile', '/users/ferry/gifts', '/users/ferry/pseuds',
    '/users/ferry/pseuds/tea/works', '/users/ferry/pseuds/new', '/users/login', '/users/logout', '/users/password',
    '/users/password/new', '/users/sign_up', '/users/cancel', '/users/edit',
    // Names that nobody can have there.
    '/users/ab', '/users/_ferry', '/users/ferry_', '/users/fer%20ry', '/users/f%C3%A9rry', `/users/${'a'.repeat(41)}`, '/users/..%2Fworks',
    '/users/ferry/pseuds/a%2Fb', '/users/ferry/pseuds/a(b)', '/users/ferry/pseuds/%20tea', '/users/ferry/pseuds/%', '/users/ferry/pseuds/a+b',
    '/users/ferry/pseuds/%00', '/users/ferry/pseuds/%E2%80%8B', '/users/ferry/pseuds/--',
  ])('%s', path => {
    expect(on(path)).toBeNull();
  });

  // They lead to what stands after the last chapter, from any other.
  test("AO3's own links to the notes at the end of the work, and to the works it has inspired", () => {
    expect(on('/chapters/456#work_endnotes')).toBeNull();
    expect(on('/chapters/456#children')).toBeNull();
  });

  test.each([
    'https://archiveofourown.org.example/works/1',
    'https://example.org/archiveofourown.org/works/1',
    'https://example.org/?https://archiveofourown.org/works/1',
    'https://archiveofourown.org@example.org/works/1',
    'https://user:word@archiveofourown.org/works/1',
    'https://archiveofourown.org:8443/works/1',
    'https://notarchiveofourown.org/works/1',
    'https://archiveofourownXorg/works/1',
    'https://download.archiveofourown.org/works/1',
    'https://test.archiveofourown.org/works/1',
    'https://insecure.ao3.org/works/1',
    'https://104.153.64.122/works/1',
    'https:/archiveofourown.org/works/1',
    'https:\\\\archiveofourown.org\\works\\1',
    ' https://archiveofourown.org/works/1',
    'ftp://archiveofourown.org/works/1',
    'intent://archiveofourown.org/works/1',
    'data:text/html,https://archiveofourown.org/works/1',
    '//archiveofourown.org/works/1',
    '/works/1',
    'mailto:someone@archiveofourown.org',
    'about:blank',
    '',
    undefined,
    null,
    42,
    { url: 'https://archiveofourown.org/works/1' },
  ])('%s', url => {
    expect(ao3Link(url)).toBeNull();
  });
});
