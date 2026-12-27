// Which provider the app's whole-work jobs go to, and when they ask it again
// (main/screens/translation/wholeWorkJobs.js), with the real controller, runner, session, queue,
// runtime and database. Only the settings and the engines are stand-ins, and the queue does not wait.

jest.mock('../../main/translation/configStore', () => ({ loadTranslationSettings: jest.fn() }));
jest.mock('../../main/translation/cacheDb', () => ({ translationCache: jest.fn() }));
jest.mock('../../main/translation/appDeps', () => ({ appAdapterDeps: () => ({}) }));
jest.mock('../../main/translation/providers/registry', () => ({
  ...jest.requireActual('../../main/translation/providers/registry'),
  createAdapter: config => ({
    kind: 'openai-compatible',
    model: config.model,
    translateBatch: async req => {
      mockEngine.sent.push(`${config.id} ${req.segments.map(s => s.text).join(' ')}`);
      await mockEngine.answer(config);
      return {
        translations: new Map(req.segments.map(s => [s.index, `譯${s.text}`])),
        finish: 'complete',
        model: config.model,
        usage: { inputTokens: 1, outputTokens: 1 },
      };
    },
  }),
}));
jest.mock('../../main/translation/scheduler', () => {
  const real = jest.requireActual('../../main/translation/scheduler');
  return { ...real, createScheduler: options => real.createScheduler({ ...options, setTimer: fn => setTimeout(fn, 0) }) };
});
jest.mock('../../main/screens/translation/glossaryShared', () => ({
  loadGlossary: async () => ({ entries: [], rev: 0 }),
  workContext: async () => ({ tags: [], title: 'W', fandoms: [], relationships: [], characters: [] }),
}));

import { nodeDb } from './helpers/nodeDb';
import { migrateCache } from '../../main/translation/cache';
import { translationCache } from '../../main/translation/cacheDb';
import { loadTranslationSettings } from '../../main/translation/configStore';
import { TranslationError } from '../../main/translation/providers/types';
import { forgetRuntime } from '../../main/translation/runtime';
import { getJob } from '../../main/translation/wholeWork/jobStore';
import { attachWholeWorkHost, wholeWorkJobs } from '../../main/screens/translation/wholeWorkJobs';

const mockEngine = { sent: [], answer: async () => undefined };
const CHEAP = { id: 'cheap', presetId: 'deepseek', model: 'deepseek-flash', instructions: '' };
const DEAR = { id: 'dear', presetId: 'openai', model: 'big', instructions: '' };
let db;
let work = 0;

const use = (activeId, ...configs) =>
  loadTranslationSettings.mockResolvedValue({ version: 1, configs, activeId, target: 'zh-Hans' });
const job = () => getJob(db, work, 'zh-Hans');
const start = (config, chapters = ['1']) =>
  wholeWorkJobs.start({ workId: work, target: 'zh-Hans', providerId: config.presetId, model: config.model, chapters });
const resume = () => wholeWorkJobs.resume(work, 'zh-Hans');

async function until(check) {
  for (let i = 0; i < 3000; i++) {
    if (await check()) return;
    await new Promise(r => setTimeout(r, 1));
  }
  throw new Error(`timed out: ${JSON.stringify(await job())}, sent ${mockEngine.sent}`);
}
const reaches = state => until(async () => (await job())?.state === state);

beforeAll(async () => {
  db = nodeDb();
  await migrateCache(db);
  translationCache.mockResolvedValue(db);
  attachWholeWorkHost({ segments: async (_, chapter) => [{ seg: 0, text: `Chapter ${chapter}.`, kind: 'body' }] });
});

beforeEach(() => {
  work += 1;
  mockEngine.sent = [];
  mockEngine.answer = async () => undefined;
  for (const c of [CHEAP, DEAR]) forgetRuntime(c.id);
  use('cheap', CHEAP, DEAR);
});

describe('a job that an error of the provider has paused', () => {
  it.each([['payment'], ['quota'], ['auth'], ['rate_limit']])('asks again when the reader resumes it: %s', async kind => {
    mockEngine.answer = async () => {
      throw new TranslationError(kind);
    };
    await start(CHEAP);
    await reaches('paused');
    expect((await job()).error).toBe(kind);
    const tried = mockEngine.sent.length;

    // Still no balance: asked once more, and paused for the same reason.
    await resume();
    await reaches('paused');
    expect((await job()).error).toBe(kind);
    expect(mockEngine.sent.length).toBeGreaterThan(tried);

    mockEngine.answer = async () => undefined;
    await resume();
    await reaches('done');
  });

  it('asks again when the reader starts another one', async () => {
    mockEngine.answer = async () => {
      throw new TranslationError('payment');
    };
    await start(CHEAP);
    await reaches('paused');
    mockEngine.answer = async () => undefined;
    work += 1;
    await start(CHEAP);
    await reaches('done');
  });
});
