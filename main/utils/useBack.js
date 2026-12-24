import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Android's Back closes what lies over a page, before it leaves the page: `close` runs while
 * `active`. Of several the one that became active last is asked. A Modal needs none of this,
 * and iOS has no such button.
 */
export const useBack = (close, active) => {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current();
      return true;
    });
    return () => subscription.remove();
  }, [active]);
};
