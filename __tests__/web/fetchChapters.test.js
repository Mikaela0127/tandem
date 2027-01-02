jest.mock('../../main/web/requestManager', () => ({
  __esModule: true,
  default: jest.fn(),
}));

import getUrl from '../../main/web/requestManager';
import { fetchChapters } from '../../main/web/worksScreen/fetchChapters';

const PAGE = `<html><body><ol class="chapter index group">
<li><a href="/works/7/chapters/11">1. One</a> <span class="datetime">(2026-01-02)</span></li>
<li><a href="/works/7/chapters/12">2. Two</a> <span class="datetime">(2026-01-09)</span></li>
</ol></body></html>`;

describe('fetchChapters', () => {
  let errorSpy;
  let logSpy;
  beforeEach(() => {
    getUrl.mockReset();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  it('lists the chapters of the index page', async () => {
    getUrl.mockResolvedValue(PAGE);
    const chapters = await fetchChapters('7');
    expect(chapters.map(ch => String(ch.id))).toEqual(['11', '12']);
  });

  // A failed request is not "no chapters": the caller would take the work for a
  // one-shot and delete its real chapters.
  it('throws when the page cannot be fetched', async () => {
    const refused = Object.assign(new Error('AO3 asked for a pause'), { status: 429 });
    getUrl.mockRejectedValue(refused);
    await expect(fetchChapters('7')).rejects.toBe(refused);
  });

  // An error or login page that arrived as a normal reply.
  it('throws when the page has no chapter index', async () => {
    getUrl.mockResolvedValue('<html><body><p>Retry later</p></body></html>');
    await expect(fetchChapters('7')).rejects.toThrow('No chapter index');
  });

  // The caller would take it for a work of one chapter without an id, and the reader's place in the
  // chapter that it has would be gone.
  it.each([
    ['is cut off before the first chapter', PAGE.slice(0, PAGE.indexOf('<li>') + 2)],
    ['names no chapter', '<html><body><ol class="chapter index group"></ol></body></html>'],
    ['gives a chapter no id', PAGE.replace('/works/7/chapters/12', '/works/7')],
  ])('throws when the index %s', async (_, page) => {
    getUrl.mockResolvedValue(page);
    await expect(fetchChapters('7')).rejects.toThrow('No chapter index');
  });

  // As one that a Wi-Fi network shows until the reader has signed in to it.
  it('says whether that page was one of AO3', async () => {
    const nameOf = async html => {
      getUrl.mockResolvedValue(html);
      return fetchChapters('7').catch(({ name }) => name);
    };
    expect(await nameOf('<html><body><h1>Welcome</h1></body></html>')).toBe('NotFromAo3Error');
    expect(await nameOf('<html><body><a href="/users/login">Log In</a></body></html>')).toBe('Error');
  });

  it('lists the single chapter of a one-shot', async () => {
    getUrl.mockResolvedValue(`<html><body><ol class="chapter index group">
<li><a href="/works/7/chapters/11">1. Chapter 1</a> <span class="datetime">(2026-01-02)</span></li>
</ol></body></html>`);
    const chapters = await fetchChapters('7');
    expect(chapters.map(ch => String(ch.id))).toEqual(['11']);
  });

  it('asks as an interactive request by default and as a background one when told', async () => {
    getUrl.mockResolvedValue(PAGE);
    const index = 'https://archiveofourown.org/works/7/navigate?view_adult=true';
    await fetchChapters('7');
    expect(getUrl).toHaveBeenLastCalledWith(index, false, expect.anything());
    await fetchChapters('7', true);
    expect(getUrl).toHaveBeenLastCalledWith(index, true, expect.anything());
  });
});
