import { GlossaryImportError, importErrorKey, updateFromSource } from '../../main/translation/glossary/importer';

const en = require('../../languages/en.json');
const zh = require('../../languages/zh-Hans.json');

const reply = (text: string) => async () => ({ ok: true, status: 200, text: async () => text });
const imported = { id: 1, sourceUrl: 'https://raw.githubusercontent.com/a/b/main/x.txt', version: '1' } as any;

describe('importErrorKey', () => {
  it('names each reason with its own string, present in English and Simplified Chinese', () => {
    const keys = (['url', 'network', 'too-large', 'format'] as const).map(r => importErrorKey(new GlossaryImportError(r, 'x')));
    expect(keys).toEqual([
      'glossary_import_error_url',
      'glossary_import_error_network',
      'glossary_import_error_size',
      'glossary_import_error_format',
    ]);
    expect(keys.filter(k => !(k in en) || !(k in zh))).toEqual([]);
  });

  it('tells a changed or oversized source file apart from a network failure on update', async () => {
    const store = { replaceEntries: jest.fn() } as any;
    const format = await updateFromSource(store, imported, reply('not a glossary')).catch(e => e);
    expect(importErrorKey(format)).toBe('glossary_import_error_format');
    const large = await updateFromSource(store, imported, reply('x'.repeat(3 * 1024 * 1024))).catch(e => e);
    expect(importErrorKey(large)).toBe('glossary_import_error_size');
    expect(store.replaceEntries).not.toHaveBeenCalled();
  });
});
