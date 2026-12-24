// The menu and the sheets of a work card, one set for a whole list. On an iPad the number
// of columns changes with the window, and then a card is made anew: a sheet of its own
// would close with it.
import React, { createContext, useCallback, useMemo, useState } from 'react';
import BookDetailsModal from './BookDetailsModal';
import QuickActionsModal from './QuickActionsModal';

/** `open({ kind, anchorRef, book, theme, ... })`; null where a card has its own. */
export const CardDialogs = createContext(null);

export function CardDialogsHost({ children }) {
  // The work stays while its sheet fades.
  const [shown, setShown] = useState(null);
  const dialogs = useMemo(() => ({ open: setShown }), []);
  const show = useCallback(kind => setShown(current => ({ ...current, kind })), []);
  const close = useCallback(() => show(null), [show]);

  return (
    <CardDialogs.Provider value={dialogs}>
      {children}
      {shown ? (
        <React.Fragment key={shown.book.id}>
          <QuickActionsModal
            isOpen={shown.kind === 'quickActions'}
            onClose={close}
            anchorRef={shown.anchorRef}
            work={shown.book}
            theme={shown.theme}
            libraryDAO={shown.libraryDAO}
            workDAO={shown.workDAO}
          />
          <BookDetailsModal
            book={shown.book}
            isOpen={shown.kind === 'details'}
            onClose={close}
            mode="full"
            theme={shown.theme}
            onShowAllTags={() => show('allTags')}
            openTagSearch={shown.openTagSearch}
          />
          <BookDetailsModal
            book={shown.book}
            isOpen={shown.kind === 'allTags'}
            onClose={close}
            mode="allTags"
            theme={shown.theme}
            openTagSearch={shown.openTagSearch}
          />
        </React.Fragment>
      ) : null}
    </CardDialogs.Provider>
  );
}

/**
 * A stand-in for a ref: the point of `cardRef` that was touched, or its middle. The last one
 * known once the card is gone, made anew in another row.
 */
export const touchedPoint = (cardRef, event) => {
  const { pageX, pageY } = event?.nativeEvent ?? {};
  let offset = null;
  let last = [0, 0, 0, 0];
  return {
    current: {
      measureInWindow: report => {
        if (!cardRef.current) {
          report(...last);
          return;
        }
        cardRef.current.measureInWindow((x, y, width, height) => {
          if (!width) {
            report(...last);
            return;
          }
          offset ??= pageX == null ? { x: width / 2, y: height / 2 } : { x: pageX - x, y: pageY - y };
          last = [x + Math.min(offset.x, width), y + Math.min(offset.y, height), 1, 1];
          report(...last);
        });
      },
    },
  };
};
