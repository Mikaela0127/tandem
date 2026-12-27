// The Mac app ends the moment its window closes. ios/CO3/MacApp.swift says so first, and gives
// what still has to be saved up to a second.
import { useEffect, useRef } from 'react';
import { NativeEventEmitter, NativeModules } from 'react-native';
import { IS_MAC } from './tablet';

const native = IS_MAC ? NativeModules.TabletInput : undefined;
const waiting = new Set();

if (native) {
  new NativeEventEmitter(native).addListener('quit', async () => {
    await Promise.allSettled([...waiting].map(async save => save.current()));
    native.saved();
  });
}

let unfinished = 0;

/**
 * Runs `task`, and gives what it gives. A Mac app that the reader closes meanwhile ends only when
 * that is done, or after 35 seconds. While it ends (below) it could not remove cookies any more:
 * the web view does so on the main thread, which then waits.
 */
export const finishBeforeQuit = async task => {
  unfinished += 1;
  if (unfinished === 1) native?.hold(true);
  try {
    return await task();
  } finally {
    unfinished -= 1;
    if (unfinished === 0) native?.hold(false);
  }
};

/** Calls the latest `save` when the Mac app is about to end, and waits for it. */
export const useBeforeQuit = save => {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    waiting.add(latest);
    return () => waiting.delete(latest);
  }, []);
};
