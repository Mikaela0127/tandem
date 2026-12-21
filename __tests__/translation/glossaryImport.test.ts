import { nodeDb } from './helpers/nodeDb';
import { GlossaryStore } from '../../main/translation/glossary/store';
import {
  fetchGlossaryText,
  GlossaryImportError,
  isAllowedGlossaryUrl,
  nameFromUrl,
  parseIndex,
  suggestFandom,
  updateFromSource,
} from '../../main/translation/glossary/importer';

const reply = (text: string, status = 200) => async () => ({ ok: status < 400, status, text: async () => text });

describe('glossary import', () => {
  it('accepts only the hosts ao3-chinese accepts', () => {
    expect(isAllowedGlossaryUrl('https://raw.githubusercontent.com/a/b/main/x.txt')).toBe(true);
    expect(isAllowedGlossaryUrl('https://cdn.jsdelivr.net/gh/a/b@main/x.txt')).toBe(true);
    expect(isAllowedGlossaryUrl('https://cdn.jsdelivr.net/npm/x')).toBe(false);
    expect(isAllowedGlossaryUrl('http://raw.githubusercontent.com/a/b')).toBe(false);
    expect(isAllowedGlossaryUrl('https://raw.githubusercontent.com.evil.example/a')).toBe(false);
    expect(isAllowedGlossaryUrl('https://user@raw.githubusercontent.com/a')).toBe(false);
    expect(isAllowedGlossaryUrl('not a url')).toBe(false);
  });

  it('refuses other hosts before fetching, and large or failed responses', async () => {
    const never = jest.fn();
    await expect(fetchGlossaryText('https://example.com/x.txt', never as any)).rejects.toMatchObject({ reason: 'url' });
    expect(never).not.toHaveBeenCalled();
    const url = 'https://raw.githubusercontent.com/a/b/main/x.txt';
    await expect(fetchGlossaryText(url, reply('x'.repeat(3 * 1024 * 1024)))).rejects.toMatchObject({ reason: 'too-large' });
    await expect(fetchGlossaryText(url, reply('', 404))).rejects.toBeInstanceOf(GlossaryImportError);
  });

  it('reads the community index, dropping hidden and foreign entries', () => {
    const items = parseIndex([
      { name: 'BanG Dream', tags: ['梦想协奏曲'], url: 'https://raw.githubusercontent.com/V/a/main/g/BanG%20Dream.txt', maintainer: 'V', visibility: true, feedback: 'https://github.com/V' },
      { name: 'Hidden', url: 'https://raw.githubusercontent.com/V/a/main/h.txt', visibility: false },
      { name: 'Elsewhere', url: 'https://example.com/e.txt' },
      'junk',
    ]);
    expect(items).toEqual([
      { name: 'BanG Dream', tags: ['梦想协奏曲'], url: 'https://raw.githubusercontent.com/V/a/main/g/BanG%20Dream.txt', maintainer: 'V', feedback: 'https://github.com/V' },
    ]);
    expect(parseIndex({})).toEqual([]);
  });

  it('suggests the fandom tag and a name from the URL', () => {
    expect(suggestFandom(['BanG Dream', '梦想协奏曲'], ['Original Work', 'BanG Dream! (Anime)'])).toBe('BanG Dream! (Anime)');
    expect(suggestFandom(['X'], ['Xena'])).toBeNull();
    expect(nameFromUrl('https://raw.githubusercontent.com/V/a/main/g/BanG%20Dream.txt?x=1')).toBe('BanG Dream');
  });

  it('updates an imported glossary only when the version changed', async () => {
    const db = nodeDb();
    const store = new GlossaryStore(db, () => 5);
    await store.ensureSchema();
    const url = 'https://raw.githubusercontent.com/V/a/main/g.txt';
    const id = await store.createGlossary(
      { name: 'g', scope: 'global', sourceUrl: url, version: '1' },
      [{ source: 'Old', target: '旧', kind: 'name', caseSensitive: true }],
    );
    const g = (await store.getGlossary(id))!;
    expect(await updateFromSource(store, g, reply('版本号：1\n词条\nNew：新\n'))).toEqual({ updated: false, version: '1' });
    expect((await store.listEntries(id)).map(e => e.source)).toEqual(['Old']);
    expect(await updateFromSource(store, g, reply('版本号：2\n维护者：V\n词条\nNew：新\n'))).toEqual({ updated: true, version: '2' });
    expect((await store.listEntries(id)).map(e => e.source)).toEqual(['New']);
    expect(await store.getGlossary(id)).toMatchObject({ version: '2', maintainer: 'V', sourceUrl: url });
  });
});
