import { useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { onLibraryChanged } from '../../storage/dao/LibraryDAO';

/**
 * Calls `refresh` when the reader comes back to this screen from a page over it, and when
 * the library changes while the screen is shown. Not when the screen first opens.
 */
export function useLibraryRefresh(refresh) {
  const latest = useRef(refresh);
  latest.current = refresh;
  const opened = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (opened.current) latest.current();
      opened.current = true;
      // An update check can add many works in a row: one refresh for all of them.
      let timer;
      const stop = onLibraryChanged(() => {
        clearTimeout(timer);
        timer = setTimeout(() => latest.current(), 100);
      });
      return () => {
        stop();
        clearTimeout(timer);
      };
    }, []),
  );
}
