// The active runtime (runtime.ts): a configuration change builds a new scheduler and
// leaves the old one working for the reader sessions and whole-work jobs that hold it.
jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: jest.fn() }));
// No keychain and no network: the adapter is built but never called.
jest.mock('../../main/translation/appDeps', () => ({
  appAdapterDeps: () => ({
    fetch: () => Promise.reject(new Error('no network in tests')),
    getKey: () => Promise.reject(new Error('no key in tests')),
  }),
}));

import { loadTranslationSettings, type TranslationSettings } from '../../main/translation/configStore';
import { activeRuntime } from '../../main/translation/runtime';
import type { BatchResult } from '../../main/translation/providers/types';

const load = loadTranslationSettings as jest.MockedFunction<typeof loadTranslationSettings>;

function settings(instructions: string): TranslationSettings {
  return {
    version: 1,
    activeId: 'c1',
    target: 'zh-Hans',
    configs: [{ id: 'c1', presetId: 'deepseek', model: 'deepseek-flash', instructions }],
  };
}

const result: BatchResult = { translations: new Map([[0, '译文']]), finish: 'complete', model: 'm' };

test('a configuration change builds a new scheduler and leaves the old one working', async () => {
  load.mockResolvedValue(settings('first'));
  const first = (await activeRuntime())!;
  expect((await activeRuntime())!.scheduler).toBe(first.scheduler);

  let finish: (r: BatchResult) => void = () => undefined;
  let started: () => void = () => undefined;
  const running = new Promise<void>(go => (started = go));
  const pending = first.scheduler.submit({
    key: 'k1',
    chapterId: 'c',
    priority: 0,
    sourceChars: 1,
    run: () =>
      new Promise<BatchResult>(resolve => {
        finish = resolve;
        started();
      }),
  });
  await running;

  load.mockResolvedValue(settings('second'));
  const second = (await activeRuntime())!;
  expect(second.scheduler).not.toBe(first.scheduler);
  expect(second.config.instructions).toBe('second');

  // The request in flight on the old scheduler still completes, and it takes more work.
  finish(result);
  await expect(pending).resolves.toBe(result);
  await expect(
    first.scheduler.submit({ key: 'k2', chapterId: 'c', priority: 0, sourceChars: 1, run: async () => result }),
  ).resolves.toBe(result);
});
