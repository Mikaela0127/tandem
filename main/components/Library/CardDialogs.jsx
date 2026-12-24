// The menu and the sheets of a work card, one set for a whole list. On a tablet the number
// of columns changes with the window, and then a card is made anew: a sheet of its own
// would close with it.
import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import BookDetailsModal from './BookDetailsModal';
import QuickActionsModal from './QuickActionsModal';
import { placeOf } from '../../utils/placeOf';

/** `open({ kind, anchorRef, book, ... })` and `cards`, by work; null where a card has its own. */
export const CardDialogs = createContext(null);

export function CardDialogsHost({ theme, children }) {
  // The work stays while its sheet fades.
  const [shown, setShown] = useState(null);
  const dialogs = useMemo(() => ({ open: setShown, cards: new Map() }), []);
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
            theme={theme}
            libraryDAO={shown.libraryDAO}
            workDAO={shown.workDAO}
          />
          <BookDetailsModal
            book={shown.book}
            isOpen={shown.kind === 'details'}
            onClose={close}
            mode="full"
            theme={theme}
            onShowAllTags={() => show('allTags')}
            openTagSearch={shown.openTagSearch}
          />
          <BookDetailsModal
            book={shown.book}
            isOpen={shown.kind === 'allTags'}
            onClose={close}
            mode="allTags"
            theme={theme}
            openTagSearch={shown.openTagSearch}
          />
        </React.Fragment>
      ) : null}
    </CardDialogs.Provider>
  );
}

/** The dialogs of the list around a card, which gives its `id` and `ref`; null where it has its own. */
export const useCardDialogs = (id, ref) => {
  const dialogs = useContext(CardDialogs);
  useLayoutEffect(() => {
    if (!dialogs) return undefined;
    const { cards } = dialogs;
    cards.set(id, ref);
    return () => {
      // In another number of columns the card is made anew, before this one goes.
      if (cards.get(id) === ref) cards.delete(id);
    };
  }, [dialogs, id, ref]);
  return dialogs;
};

/**
 * A stand-in for a ref: the point of the card that was touched, or its middle. `find` gives
 * the ref of the card as it is now; the last point known is used while there is none.
 */
export const touchedPoint = (find, event) => {
  const { pageX, pageY } = event?.nativeEvent ?? {};
  let offset = null;
  let last = [0, 0, 0, 0];
  const place = report => {
    const card = find()?.current;
    if (!card) {
      report(...last);
      return;
    }
    placeOf(card, (x, y, width, height) => {
      if (!width) {
        report(...last);
        return;
      }
      offset ??= pageX == null ? { x: width / 2, y: height / 2 } : { x: pageX - x, y: pageY - y };
      last = [x + Math.min(offset.x, width), y + Math.min(offset.y, height), 1, 1];
      report(...last);
    });
  };
  return {
    current: {
      measureInWindow: place,
      // The place on the page comes last here.
      measure: report => place((x, y, width, height) => report(0, 0, width, height, x, y)),
    },
  };
};
