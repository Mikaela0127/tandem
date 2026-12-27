import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/**
 * For what opens a page once it has loaded, such as a chapter: `await stillHere()` tells whether
 * the reader is still on this page. Whoever has gone back or on to another page stays there,
 * since opening a page changes whichever is on top.
 *
 * On iOS a page that is being swiped away is the one on top until it is gone, so the answer
 * waits for the end of the swipe.
 */
export const useStillHere = () => {
  const navigation = useNavigation();
  const swiped = useRef(false);
  const waiting = useRef([]);
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const settled = () => {
      swiped.current = false;
      waiting.current.splice(0).forEach(goOn => goOn());
    };
    const listeners = [
      navigation.addListener('transitionStart', ({ data }) => {
        // Not on top any more: the app itself has changed the page.
        if (data.closing && navigation.isFocused()) swiped.current = true;
        else settled();
      }),
      navigation.addListener('gestureCancel', settled),
    ];
    return () => {
      listeners.forEach(remove => remove());
      settled();
    };
  }, [navigation]);
  return useCallback(async () => {
    if (swiped.current) await new Promise(goOn => waiting.current.push(goOn));
    return navigation.isFocused();
  }, [navigation]);
};
