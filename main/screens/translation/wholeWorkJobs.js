// The app's one whole-work job controller (translation design 6.5). WholeWorkHost, at
// the app root, supplies the chapter segmenter and the work data while it is mounted.

import { createJobController } from '../../translation/wholeWork/controller';
import { translationCache } from '../../translation/cacheDb';
import { providerIdFor } from '../../translation/cache';
import { loadTranslationSettings } from '../../translation/configStore';
import { activeRuntime, runtimeFor } from '../../translation/runtime';
import { cannotRead } from '../../translation/tags/translator';
import { loadReaderPrefs } from '../../translation/readerPrefs';
import { wishToAsk } from '../../translation/wishAnswers';
import { loadGlossary, workContext } from './glossaryShared';

let host = null; // { segments(workId, chapterId, signal), lookInto(workId, chapterIds), workDAO }

export function attachWholeWorkHost(next) {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

const wishLeft = async (workId, said) => wishToAsk(workId, await loadReaderPrefs().catch(() => null), said);

/**
 * The author's words that the reader has to be asked about before chapters of the work are sent, or null.
 * `said`: in the tags or the summary. The notes are on the pages: of the chapters that are stored it looks into
 * those where authors write such a thing, before the first and after the last, and into the one at `next`.
 */
export async function wishBefore(workId, said, chapterIds, next = 0) {
  await host?.lookInto(workId, [chapterIds[next], chapterIds[0], chapterIds[chapterIds.length - 1]]);
  return wishLeft(workId, said);
}

export const wholeWorkJobs = createJobController({
  db: translationCache,
  now: () => Date.now(),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  // No balance, a refused key, an allowance used up, too many requests: the provider's queue refuses
  // everything after these until it is told to go on. Not while it only waits as the provider asked.
  async asked() {
    const rt = await activeRuntime();
    if (!rt) return null;
    if (['stopped', 'quota'].includes(rt.scheduler.state().status)) rt.scheduler.resume();
    return { providerId: rt.providerId, model: rt.config.model };
  },
  // The provider whose price the reader accepted, also when another is in use by now: this is asked
  // again whenever the app comes back to the front. The job keeps its own target too.
  async prepare(job) {
    const { configs, activeId } = await loadTranslationSettings();
    const own = configs.filter(c => providerIdFor(c) === job.providerId && c.model === job.model);
    const rt = await runtimeFor((own.find(c => c.id === activeId) ?? own[0])?.id ?? null);
    if (!rt) return activeId == null ? null : 'changed';
    // Read a second time for the runtime: it can have been saved with another model in between.
    if (rt.providerId !== job.providerId || rt.config.model !== job.model) return 'changed';
    const { tags, language, wish, ...work } = await workContext(host?.workDAO, job.workId, '');
    if (cannotRead(rt.adapter.kind, language)) return 'language';
    if (await wishBefore(job.workId, wish, job.chapters, job.nextIndex)) return 'wish';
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
  async mustAsk(workId) {
    return (await wishLeft(workId)) != null;
  },
});
