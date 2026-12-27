import React, { useState } from 'react';
import { ScrollView } from 'react-native';

// The scroll view holds on to the first of its children on show, from this one on: where what
// stands above it changes its height, the view scrolls by as much. Child 0 is the work, which
// starts at the top and so never moves; child 1 is the heading of the chapters.
const HOLD_WORK = { minIndexForVisible: 0 };
const HOLD_CHAPTERS = { minIndexForVisible: 1 };

/**
 * The scroll view of the chapters of a work, for a list with the work as its header and their
 * heading as its first row. The translations of titles, summaries and tags come late and change
 * the height of the header: the chapters on show stay where they are.
 * `from`: a ref with how far down the header its summary ends. Until the reader has come that
 * far, the header grows downwards, as it must where a tap opens the summary.
 * `alone`: nothing stands above the chapters.
 */
export default function ChapterScroll({ from, alone, onScroll, ...props }) {
  const [past, setPast] = useState(false);
  return (
    <ScrollView
      {...props}
      onScroll={event => {
        setPast(event.nativeEvent.contentOffset.y > from.current);
        onScroll?.(event);
      }}
      // Changed rather than set and taken away: iOS would go by where a child stood when it was
      // last set.
      maintainVisibleContentPosition={alone ? undefined : past ? HOLD_CHAPTERS : HOLD_WORK}
    />
  );
}
