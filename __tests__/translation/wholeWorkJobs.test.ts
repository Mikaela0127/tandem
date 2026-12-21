import { nodeDb } from './helpers/nodeDb';
import { migrateCache } from '../../main/translation/cache';
import {
  deleteJob,
  getJob,
  listJobs,
  pauseInterruptedJobs,
  startJob,
  updateJob,
} from '../../main/translation/wholeWork/jobStore';

async function fresh() {
  const db = nodeDb();
  await migrateCache(db);
  return db;
}

describe('whole-work job store', () => {
  it('starts, updates, lists and deletes a job', async () => {
    const db = await fresh();
    const job = await startJob(db, { workId: 42, target: 'zh-Hans', providerId: 'p', model: 'm', chapters: ['7', '8', ''] }, 10);
    expect(job).toMatchObject({ workId: 42, chapters: ['7', '8'], nextIndex: 0, state: 'running', error: null, charsDone: 0, createdAt: 10 });
    await updateJob(db, 42, 'zh-Hans', { nextIndex: 1, charsDone: 500, state: 'paused', error: 'quota' }, 20);
    expect(await getJob(db, 42, 'zh-Hans')).toMatchObject({ nextIndex: 1, charsDone: 500, state: 'paused', error: 'quota', updatedAt: 20 });
    expect(await getJob(db, 42, 'zh-Hant')).toBeNull();
    expect((await listJobs(db, 'paused')).map(j => j.workId)).toEqual([42]);
    await expect(updateJob(db, 42, 'zh-Hans', { state: 'nope' as any }, 30)).rejects.toThrow();
    await deleteJob(db, 42, 'zh-Hans');
    expect(await listJobs(db)).toEqual([]);
  });

  it('restarting replaces the row; an interrupted job shows as paused', async () => {
    const db = await fresh();
    await startJob(db, { workId: 1, target: 'zh-Hant', providerId: 'p', model: 'm', chapters: ['1'] }, 1);
    await updateJob(db, 1, 'zh-Hant', { state: 'done', nextIndex: 1 }, 2);
    await startJob(db, { workId: 1, target: 'zh-Hant', providerId: 'q', model: 'n', chapters: ['1', '2'] }, 3);
    await startJob(db, { workId: 2, target: 'zh-Hant', providerId: 'p', model: 'm', chapters: ['5'] }, 3);
    await pauseInterruptedJobs(db, 4);
    expect((await listJobs(db)).map(j => [j.workId, j.state, j.nextIndex, j.providerId])).toEqual([
      [1, 'paused', 0, 'q'],
      [2, 'paused', 0, 'p'],
    ]);
    await expect(startJob(db, { workId: 3, target: 'zh-Hant', providerId: 'p', model: 'm', chapters: [] }, 5)).rejects.toThrow();
    await expect(startJob(db, { workId: 3, target: 'zh-Hant', providerId: 'p', model: 'm', chapters: ['x1'] }, 5)).rejects.toThrow();
    await updateJob(db, 1, 'zh-Hant', { constructor: 'x' } as any, 6);
    expect(await getJob(db, 1, 'zh-Hant')).toMatchObject({ providerId: 'q', updatedAt: 6 });
  });

  it('changes a row only when it matches the job and the state asked for', async () => {
    const db = await fresh();
    await startJob(db, { workId: 5, target: 'zh-Hans', providerId: 'p', model: 'm', chapters: ['1'] }, 1);
    await updateJob(db, 5, 'zh-Hans', { state: 'done', nextIndex: 1 }, 2, { createdAt: 1 });
    await updateJob(db, 5, 'zh-Hans', { state: 'paused' }, 3, { state: 'running' });
    await updateJob(db, 5, 'zh-Hans', { state: 'paused' }, 4, { createdAt: 99 });
    expect(await getJob(db, 5, 'zh-Hans')).toMatchObject({ state: 'done', nextIndex: 1, updatedAt: 2 });
    await updateJob(db, 5, 'zh-Hans', { state: 'paused' }, 5, { createdAt: 1, state: 'done' });
    expect(await getJob(db, 5, 'zh-Hans')).toMatchObject({ state: 'paused', updatedAt: 5 });
    await expect(updateJob(db, 5, 'zh-Hans', { error: null }, 6, { state: 'nope' as any })).rejects.toThrow();
  });
});
