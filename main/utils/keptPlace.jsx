// Keeps the place in a scrolling page of cards while the window changes: the card that was
// at the top stays there, in however many columns the cards stand by then. For an iPad.
import React, { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { IS_TABLET } from './tablet';

const REST = 80;
const SETTLE = 400;

/**
 * The card to hold on to, of `cards` ({ id, top, bottom } within the page, in any order):
 * the highest that still shows at the scroll offset `y`, with how far `y` is into it. null
 * at the top of the page, which stays the top.
 */
export const cardAt = (cards, y) => {
  if (y <= 0) return null;
  let best = null;
  cards.forEach(card => {
    if (card.bottom <= y) return;
    if (!best || card.top < best.top) best = card;
  });
  if (!best) return null;
  return { id: best.id, into: y - best.top, height: Math.max(1, best.bottom - best.top) };
};

/** The scroll offset that puts `held` (of cardAt) back, now that its card has this place. */
export const offsetOf = (held, { top, bottom }) => {
  // Above the card: the same distance. Inside it: the same part of it.
  const into = held.into < 0 ? held.into : (held.into / held.height) * (bottom - top);
  return Math.max(0, Math.round(top + into));
};

const Cards = createContext(null);
const NOT_KEPT = () => undefined;

/** Gives the `ref` for the card with an id, on a page that keeps its place. */
export const useCardRef = () => useContext(Cards) ?? NOT_KEPT;

/**
 * For a ScrollView or a FlatList. `layout` changes with whatever lays the cards out anew.
 * `props` go to the list, with its `ref`; its cards take `cardRef(id)`, which those inside
 * `wrap` get from useCardRef. Nothing at all on a phone.
 */
export const useKeptPlace = layout => {
  const list = useRef(null);
  const kept = useRef(null);
  kept.current ??= { cards: new Map(), refs: new Map(), held: null, y: 0, placedAt: 0, timer: null };
  const mine = kept.current;

  const { place, props, cardRef } = useMemo(() => {
    const view = () => list.current?.getScrollResponder?.();
    const rects = () => {
      const page = view()?.getInnerViewRef?.()?.getBoundingClientRect?.();
      if (!page) return [];
      return [...mine.cards].map(([id, node]) => {
        const rect = node.getBoundingClientRect();
        return { id, top: rect.top - page.top, bottom: rect.bottom - page.top };
      });
    };
    return {
      place: () => {
        const card = mine.held && rects().find(({ id }) => id === mine.held.id);
        if (card) view().scrollTo({ y: offsetOf(mine.held, card), animated: false });
      },
      props: {
        onScroll: event => {
          mine.y = event.nativeEvent.contentOffset.y;
          // Not what the change of the window or the putting back does to the page.
          if (Date.now() - mine.placedAt < SETTLE) return;
          clearTimeout(mine.timer);
          mine.timer = setTimeout(() => {
            mine.held = cardAt(rects(), mine.y);
          }, REST);
        },
        onScrollBeginDrag: () => {
          mine.placedAt = 0;
        },
        scrollEventThrottle: 16,
      },
      cardRef: id => {
        if (!mine.refs.has(id)) {
          mine.refs.set(id, node => {
            if (node) mine.cards.set(id, node);
            else mine.cards.delete(id);
          });
        }
        return mine.refs.get(id);
      },
    };
  }, [mine]);

  const drawn = useRef(layout);
  useLayoutEffect(() => {
    if (!IS_TABLET || drawn.current === layout) return undefined;
    drawn.current = layout;
    clearTimeout(mine.timer);
    if (!mine.held) return undefined;
    mine.placedAt = Date.now();
    place();
    // Again when the page has its new height, up to which it can scroll.
    const frame = requestAnimationFrame(() => mine.placedAt && place());
    return () => cancelAnimationFrame(frame);
  }, [layout, mine, place]);
  useLayoutEffect(() => () => clearTimeout(mine.timer), [mine]);

  if (!IS_TABLET) return { list, props: null, cardRef: NOT_KEPT, wrap: children => children };
  return { list, props, cardRef, wrap: children => <Cards.Provider value={cardRef}>{children}</Cards.Provider> };
};
