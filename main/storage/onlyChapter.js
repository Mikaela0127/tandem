import { moveDownloaded } from '../downloads/Downloader';
import { moveChapter } from '../translation/cache';
import { translationCache } from '../translation/cacheDb';
import { firstOfSeveral, onlyChapterId } from './chapterIds';

/**
 * For a work of several chapters: what was saved while it had one goes with the first of them, its
 * translation and its downloaded text. Its place does so in syncChaptersForWork. Nothing here may
 * keep the work from being saved.
 */
export async function keepOnlyChapter(workId, chapters) {
  const first = firstOfSeveral(workId, chapters);
  if (!first) return;
  const only = onlyChapterId(workId);
  try {
    await moveChapter(await translationCache(), workId, only, first.id);
  } catch (error) {
    console.error('Error keeping the translation of a first chapter:', error);
  }
  try {
    await moveDownloaded(workId, only, first.id);
  } catch (error) {
    console.error('Error keeping the text of a first chapter:', error);
  }
}
