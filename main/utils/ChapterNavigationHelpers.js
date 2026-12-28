import { fetchChapterWithTheme } from '../web/worksScreen/fetchChapter';
import { forLog } from '../web/hideFromLog';

/**
 * Open the chapter at `index`
 * @param {Object} params - Navigation parameters
 * @param {string} params.workId - Current work ID
 * @param {Array} params.chapterList - Array of chapter objects with id and title
 * @param {number} params.index - Index of the chapter to open
 * @param {Object} params.currentTheme - Theme object
 * @param {Function} params.onChapterChange - Callback when chapter changes
 * @param {Object} params.historyDAO - History storage access object
 * @param {Object} params.settingsDAO - Settings storage access object
 * @returns {Promise<Object|null>} - New chapter data or null if there is no such chapter
 */
export const navigateToChapter = async ({
  workId,
  chapterList,
  index,
  currentTheme,
  onChapterChange,
  historyDAO,
  settingsDAO,
}) => {
  const chapter = chapterList[index];
  if (!chapter) {
    console.log('Chapter not found in chapter list');
    return null;
  }

  const htmlContent = await fetchChapterWithTheme(workId, chapter.id, currentTheme, settingsDAO);

  if (historyDAO) {
    await recordChapterRead(historyDAO, workId, chapter.id, chapter.title);
  }

  const chapterData = {
    workId,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    chapterIndex: index,
    htmlContent,
    hasNextChapter: index < chapterList.length - 1,
    hasPreviousChapter: index > 0,
  };
  onChapterChange?.(chapterData);
  return chapterData;
};

/** Open the chapter after `currentChapterIndex`; null at the last one. */
export const navigateToNextChapter = ({ currentChapterIndex, ...params }) =>
  navigateToChapter({ ...params, index: currentChapterIndex + 1 });

/** Open the chapter before `currentChapterIndex`; null at the first one. */
export const navigateToPreviousChapter = ({ currentChapterIndex, ...params }) =>
  navigateToChapter({ ...params, index: currentChapterIndex - 1 });

/**
 * Record a chapter as read in the history
 * @param {Object} historyDAO - History storage access object
 * @param {string} workId - Work ID
 * @param {string} chapterId - Chapter ID
 * @param {string} chapterTitle - Chapter title
 */
const recordChapterRead = async (historyDAO, workId, chapterId, chapterTitle) => {
  try {
    if (!historyDAO || !historyDAO.addHistoryEntry) {
      console.log('History DAO not available or method not found');
      return;
    }

    const historyEntry = {
      workId,
      chapterId,
      chapterTitle,
      timestamp: Date.now(),
      progress: 0,
    };

    await historyDAO.addHistoryEntry(historyEntry);
    console.log('Chapter recorded in history');
  } catch (error) {
    console.error('Error recording chapter in history:', forLog(error));
  }
};
