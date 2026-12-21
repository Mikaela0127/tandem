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
import { activeRuntime, forgetRuntime, runtimeFor } from '../../main/translation/runtime';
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

function two(activeId: string): TranslationSettings {
  return {
    version: 1,
    activeId,
    target: 'zh-Hans',
    configs: [
      { id: 'r1', presetId: 'deepseek', model: 'deepseek-flash' },
      { id: 'r2', presetId: 'deepseek', model: 'deepseek-pro' },
    ],
  };
}

test('reading and search results on one configuration share its scheduler; another gets its own', async () => {
  load.mockResolvedValue(two('r1'));
  const reading = (await activeRuntime())!;
  expect((await runtimeFor('r1'))!.scheduler).toBe(reading.scheduler);
  expect((await runtimeFor('r2'))!.scheduler).not.toBe(reading.scheduler);
  expect(await runtimeFor('gone')).toBeNull();
  expect(await runtimeFor(null)).toBeNull();
});

test('forgetting a configuration (saved, or chosen again) starts a fresh scheduler; switching alone does not', async () => {
  load.mockResolvedValue(two('r1'));
  const a = (await activeRuntime())!;
  forgetRuntime('r1'); // a new key was saved
  const b = (await activeRuntime())!;
  expect(b.scheduler).not.toBe(a.scheduler);
  expect((await runtimeFor('r1'))!.scheduler).toBe(b.scheduler);

  // Switching the active configuration alone keeps each one's scheduler, so search
  // results already using it are not split off.
  const results = (await runtimeFor('r2'))!;
  load.mockResolvedValue(two('r2'));
  expect((await activeRuntime())!.scheduler).toBe(results.scheduler);
  load.mockResolvedValue(two('r1'));
  expect((await activeRuntime())!.scheduler).toBe(b.scheduler);
});

test('a deleted configuration loses its runtime', async () => {
  load.mockResolvedValue(two('r1'));
  const before = (await runtimeFor('r2'))!;
  load.mockResolvedValue({ ...two('r1'), configs: two('r1').configs.slice(0, 1) });
  expect(await runtimeFor('r2')).toBeNull();
  load.mockResolvedValue(two('r1'));
  expect((await runtimeFor('r2'))!.scheduler).not.toBe(before.scheduler);
});
