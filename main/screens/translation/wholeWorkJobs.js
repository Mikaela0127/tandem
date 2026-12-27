// The app's one whole-work job controller (translation design 6.5). WholeWorkHost, at
// the app root, supplies the chapter segmenter and the work data while it is mounted.

import { createJobController } from '../../translation/wholeWork/controller';
import { translationCache } from '../../translation/cacheDb';
import { activeRuntime } from '../../translation/runtime';
import { loadGlossary, workContext } from './glossaryShared';

let host = null; // { segments(workId, chapterId, signal), workDAO }

export function attachWholeWorkHost(next) {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

export const wholeWorkJobs = createJobController({
  db: translationCache,
  now: () => Date.now(),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  // No balance, a refused key, an allowance used up, too many requests: the provider's queue refuses
  // everything after these until it is told to go on. Not while it only waits as the provider asked.
  async asked() {
    const scheduler = (await activeRuntime())?.scheduler;
    if (['stopped', 'quota'].includes(scheduler?.state().status)) scheduler.resume();
  },
  // The active provider when the job (re)starts; the job keeps its own target.
  async prepare(job) {
    const rt = await activeRuntime();
    if (!rt) return null;
    const { tags, ...work } = await workContext(host?.workDAO, job.workId, '');
    const glossary = await loadGlossary(job.workId, tags);
    return {
      providerId: rt.providerId,
      model: rt.config.model,
      session: { adapter: rt.adapter, scheduler: rt.scheduler, limits: rt.limits },
      input: { work, instructions: rt.config.instructions, glossary },
    };
  },
  segments(workId, chapterId, signal) {
    if (!host) return Promise.reject(new Error('No chapter segmenter'));
    return host.segments(workId, chapterId, signal);
  },
});
