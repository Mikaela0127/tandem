import { useEffect, useState } from 'react';
import { idNow } from '../storage/chapterIds';
import { onProgressSaved } from '../storage/dao/ProgressDAO';

/** For a chapter whose newest place is the one in the library. */
export const STORED = { stored: true };

/**
 * Where the chapters stand that were open in this reader, by chapter id: always the newest place, whatever
 * incognito mode was when it was reached. { progress, anchor } for one that is not stored, else STORED; with
 * `anew` if the chapter was read to that place, its end, and has been begun at its start again since, without
 * a move there. A chapter that was only looked at in incognito mode is not among them.
 * They last as long as the reader is open, and are never stored themselves.
 */
export function useLeftPlaces(workId) {
  const [left] = useState(() => {
    const places = new Map();
    const own = new Set(); // the places of this reader that are on their way to the library
    // The slider tells no anchor.
    const isPlace = (place, { progress, anchor }) => place.progress === progress && (place.anchor ?? undefined) === anchor;
    const isOwn = save => [...own].some(place => isPlace(place, save));
    return {
      isOwn,
      get: id => places.get(id),
      set: (id, place) => places.set(id, place),
      // Of a place of this reader's own: `write` stores it.
      save: async (place, write) => {
        own.add(place);
        try {
          return await write();
        } finally {
          own.delete(place);
        }
      },
      // What is saved is newer than what was noted, also where another reader that lies over this one has
      // saved it. Only a place of this reader's own can have waited until there was a newer one.
      saved: (chapterID, save) => {
        for (const [id, place] of places) {
          if (String(idNow(id)) !== String(chapterID)) continue;
          if (isPlace(place, save) || !isOwn(save)) places.set(id, STORED);
        }
      },
    };
  });
  useEffect(
    () =>
      onProgressSaved(save => {
        if (String(save.workId) === String(workId)) left.saved(save.chapterID, save);
      }),
    [workId, left],
  );
  return left;
}
