// Of two quick taps at one place the second is not meant for what the first has brought there, or has
// taken away from over it.
import { useCallback, useEffect, useRef, useState } from 'react';

const A_MOMENT = 400;

/**
 * Tells whether something is new on the screen, or was a moment ago: since it is there at all, and again
 * whenever `shown` changes. As the onStartShouldSetResponderCapture of a view it keeps a touch from all
 * that is in it.
 */
export const useJustChanged = shown => {
  const last = useRef(null);
  if (!last.current || last.current.shown !== shown) last.current = { shown, at: Date.now() };
  return useCallback(() => Date.now() - last.current.at < A_MOMENT, []);
};

/**
 * The other way round, and as a value: whether `shown` has stayed the same for that moment. It is for
 * the pointerEvents of a view with a slider, as Android's takes a touch without asking JavaScript.
 */
export const useSettled = shown => {
  const [settled, setSettled] = useState(shown);
  useEffect(() => {
    const wait = setTimeout(setSettled, A_MOMENT, shown);
    return () => clearTimeout(wait);
  }, [shown]);
  return settled === shown;
};
