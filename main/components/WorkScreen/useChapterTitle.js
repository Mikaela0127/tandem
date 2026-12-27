import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { loadReaderPrefs } from '../../translation/readerPrefs';
import { loadTranslationSettings } from '../../translation/configStore';
import { showsResult, useResultTranslation } from '../../screens/translation/resultTranslation';
import { numberedChapterTitle, splitChapterName } from '../../translation/chapterName';

// What a translation shown outside a chapter depends on, beyond the switch.
export const resultsRevision = (prefs, settings) =>
  `${settings.target}|${prefs.resultsConfigId ?? settings.activeId}`;

/**
 * `given` of the work page, checked against the settings whenever the page comes back:
 * asking covered the provider and language of that moment, and nothing goes to another.
 */
export const useCurrentTitles = given => {
  const [now, setNow] = useState(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      Promise.all([loadReaderPrefs(), loadTranslationSettings()])
        .then(([prefs, settings]) => {
          if (live) setNow({ on: prefs.translateResults, revision: resultsRevision(prefs, settings) });
        })
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, []),
  );
  const titles = currentTitles(given, now);
  // AO3's own "Chapter N" follows the title of the work, which can come after the chapter was opened.
  const late = titles && !titles.numbered && titles.title ? titles : null;
  const { title } = useResultTranslation(
    late && { title: late.title, language: late.language },
    { revision: late?.revision },
  );
  return late && title != null ? { ...late, numbered: true } : titles;
};

/** null, for no translation, until the settings are read (`now`). */
export const currentTitles = (given, now) => {
  if (!given || !now) return null;
  if (now.revision === given.revision && (given.asked > 0 || now.on)) return given;
  return now.on ? { ...given, asked: 0, revision: now.revision } : null;
};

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
