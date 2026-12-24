import { useEffect } from 'react';
import { showsResult, useResultTranslation } from '../../screens/translation/resultTranslation';
import { numberedChapterTitle, splitChapterName } from '../../translation/chapterName';

// A chapter's translated title with its original, or null while the original is shown
// alone. `translate`: null, or how to ask for it (chapterTranslate in ChapterInfoScreen).
export const useChapterTitle = (name, translate) => {
  const parts = splitChapterName(name);
  const result = useResultTranslation(
    translate && !parts.numbered ? { title: parts.title, language: translate.language } : null,
    { asked: translate?.asked, revision: translate?.revision },
  );
  const madeBy = result.madeBy[0];
  const { onMadeBy, onFailed } = translate ?? {};
  useEffect(() => {
    if (madeBy) onMadeBy?.(madeBy);
  }, [madeBy, onMadeBy]);
  useEffect(() => {
    if (result.failed) onFailed?.();
  }, [result.failed, onFailed]);

  const translation = parts.numbered
    ? translate?.numbered
      ? numberedChapterTitle(parts.numbered)
      : null
    : result.title;
  if (!showsResult(parts.title, translation)) return null;
  return { shown: `${parts.prefix}${translation}`, original: parts.title, numbered: parts.numbered };
};
