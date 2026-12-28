// The frame around the pages: a bar at the bottom, or in a wider window of a tablet a sidebar.
import { createContext, useContext, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { IS_TABLET } from './tablet';
import { useTextScale, useWindowWidth } from './windowSize';
import { forLog } from '../web/hideFromLog';

export const RAIL_WIDTH = 72;
const FULL_WIDTH = 260;
// Every iPad that shows the app on its whole screen gets the icons, the mini too (744
// upright), whatever the text size: they do not grow with it. Only a smaller window has
// the bar, and an 8 inch Android tablet held upright (600).
const RAIL_FROM = 700;
const FULL_FROM = 1000;

export const SIDEBAR_KEY = 'tabletSidebar';
const CHOICES = ['full', 'rail', 'hidden'];

/**
 * What a window shows: `kind` is 'bar' (at the bottom), 'full', 'rail' (icons) or
 * 'hidden', `inset` the width it takes from the pages, `fullWidth` how wide the whole
 * sidebar is, also when it opens over a page. `choice` is the reader's own.
 */
export const shellLayout = (width, textScale = 1, choice = 'full') => {
  const scale = Math.max(1, textScale);
  const fullWidth = Math.round(FULL_WIDTH * Math.min(scale, 1.4));
  if (width < RAIL_FROM) return { kind: 'bar', inset: 0, fullWidth };
  if (choice === 'hidden') return { kind: 'hidden', inset: 0, fullWidth };
  if (choice === 'rail' || width < FULL_FROM * scale) return { kind: 'rail', inset: RAIL_WIDTH, fullWidth };
  return { kind: 'full', inset: fullWidth, fullWidth };
};

/** Whether the whole sidebar has room beside the pages, or can only open over them. */
export const fitsBeside = (width, textScale = 1) => width >= FULL_FROM * Math.max(1, textScale);

let choice = 'full';
// The form the sidebar had before it was hidden, for when it comes back.
let shown = 'full';
let chosen = false;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const change = next => {
  choice = next;
  if (next !== 'hidden') shown = next;
  listeners.forEach(listener => listener());
};

export const setSidebar = next => {
  chosen = true;
  change(next);
  AsyncStorage.setItem(SIDEBAR_KEY, next === 'hidden' ? `hidden ${shown}` : next).catch(err => console.warn('Sidebar not remembered:', forLog(err)));
};

/** Hides the sidebar, or brings it back in the form it had. */
export const showSidebar = visible => setSidebar(visible ? shown : 'hidden');

/** Reads the reader's choice, once, while the app starts. */
export const loadSidebar = async () => {
  if (!IS_TABLET) return;
  const saved = await AsyncStorage.getItem(SIDEBAR_KEY).catch(() => null);
  // 'hidden rail' is hidden, with the form it comes back in.
  const [saves, form] = saved?.split(' ') ?? [];
  if (chosen || !CHOICES.includes(saves)) return;
  if (form === 'rail') change(form);
  change(saves);
};

/** Whether the app is past its start and the first steps, which stand in the window alone. */
export const ShellReady = createContext(true);

const BAR = { kind: 'bar', inset: 0, fullWidth: 0 };

/** The frame of the window as it is now. Phones always have the bar. */
export const useShell = () => {
  const width = useWindowWidth();
  const textScale = useTextScale();
  const current = useSyncExternalStore(subscribe, () => choice);
  const ready = useContext(ShellReady);
  return IS_TABLET && ready ? shellLayout(width, textScale, current) : BAR;
};

/** Whether the pages of the places show their title themselves: beside the sidebar. */
export const useOwnTitle = () => useShell().kind !== 'bar';

/**
 * What the sidebar and the edges of the screen take from the page it is read in: nothing on
 * a phone, and no sidebar in the reader.
 */
export const ShellInset = createContext(0);

/** The width a page has. */
export const useContentWidth = () => useWindowWidth() - useContext(ShellInset);
