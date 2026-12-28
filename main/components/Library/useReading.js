import { useEffect, useState } from 'react';
import { onChapterOpened, onProgressSaved } from '../../storage/dao/ProgressDAO';

// Where the reader is in a work (ProgressDAO.readingIn), or null when it is not started.
// `loaded`: what the screen read with its works, so the card does not grow after it is
// drawn. The card asks all the same: a list removes cards far from the screen and
// draws them again later, when the reader may have saved since.
export function useReading(workId, progressDAO, loaded) {
  const [found, setFound] = useState(null);

  useEffect(() => {
    // Among bookmarks there are series, too.
    if (!workId) return undefined;
    let live = true;
    let latest = 0;
    const read = async () => {
      latest += 1;
      const mine = latest;
      try {
        const reading = (await progressDAO.readingIn([workId])).get(String(workId)) ?? null;
        if (live && mine === latest) setFound({ workId, reading });
      } catch {
        // The card goes without it.
      }
    };
    read();
    const readAgain = change => {
      if (String(change.workId) === String(workId)) read();
    };
    const stops = [onProgressSaved(readAgain), onChapterOpened(readAgain)];
    return () => {
      live = false;
      stops.forEach(stop => stop());
    };
  }, [workId, progressDAO]);

  return found?.workId === workId ? found.reading : loaded ?? null;
}
