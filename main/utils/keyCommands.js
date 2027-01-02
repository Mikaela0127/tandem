// The keys of a hardware keyboard, on a tablet. Each part of the app names the keys it takes
// while it is there; the latest to come has the say, so Escape closes what is on top.
// ios/CO3/TabletInput.swift hands the list to UIKit; on Android TabletInputModule.kt looks at
// each key first, with Ctrl in the place of Command.
import { useEffect, useId, useRef } from 'react';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { IS_TABLET } from './tablet';

const native = IS_TABLET ? NativeModules.TabletInput : undefined;
const events = native ? new NativeEventEmitter(native) : null;

/** { keys, blocks, order } of every part that takes keys now, the latest last. */
const scopes = [];
let count = 0;

export const idOf = ({ input, command, control, shift }) =>
  [command && 'command', control && 'control', shift && 'shift', input].filter(Boolean).join('+');

/**
 * The keys that count: of two parts that want the same one, the latest has it, and nothing
 * under a part that `blocks` has any.
 */
export const effectiveKeys = all => {
  const found = new Map();
  for (let i = all.length - 1; i >= 0; i -= 1) {
    all[i].keys.forEach(key => {
      if (key && !found.has(idOf(key))) found.set(idOf(key), key);
    });
    if (all[i].blocks) break;
  }
  return found;
};

let listening = false;
let sent = '';
const sync = () => {
  if (!native) return;
  if (!listening) {
    listening = true;
    events.addListener('keyCommand', ({ id, held }) => effectiveKeys(scopes).get(id)?.run(held));
  }
  const list = [...effectiveKeys(scopes)].map(([id, { input, command, control, shift, title = '' }]) => ({
    id,
    title,
    input,
    command: !!command,
    control: !!control,
    shift: !!shift,
  }));
  const next = JSON.stringify(list);
  if (next === sent) return;
  sent = next;
  native.setKeys(list);
};

/**
 * Takes `keys` while `active`: { input, command, control, shift, title, run }. `input` is a
 * character or one of 'escape', 'up', 'down', 'left', 'right', 'pageUp', 'pageDown', 'home'
 * and 'end'. The title stands in the list that holding the Command key shows; without one a
 * key works unlisted. On Android `run` gets true while the key is held down and repeats, which only
 * the keys that scroll do. `blocks`: what lies under this part gets no keys, as under a dialog.
 */
export const useKeyCommands = (keys, { active = true, blocks = false } = {}) => {
  const scope = useRef(null);
  scope.current ??= { keys, blocks, order: 0 };
  // Counted while drawing and not in the effect: of two that come together, what is inside
  // draws after what is around it, but has its effects first.
  if (!active) scope.current.order = 0;
  else if (!scope.current.order) scope.current.order = count += 1;
  useEffect(() => {
    if (!IS_TABLET || !active) return undefined;
    const mine = scope.current;
    scopes.push(mine);
    // What blocks lies over all that does not, also over a part that comes back under it.
    scopes.sort((a, b) => a.blocks - b.blocks || a.order - b.order);
    sync();
    return () => {
      scopes.splice(scopes.indexOf(mine), 1);
      sync();
    };
  }, [active]);
  // The handlers and titles of the latest render.
  useEffect(() => {
    scope.current.keys = keys;
    scope.current.blocks = blocks;
    if (IS_TABLET && active) sync();
  });
};

export const useEscape = (close, options) =>
  useKeyCommands([close && { input: 'escape', run: close }], options);

/**
 * Whether a field may have the focus without being asked for: on an Android tablet, once a
 * key or a mouse was used, the system always gives it to something.
 */
export const focusByKeys = () => !!native?.focusByKeys?.();

/** Whether a key or a mouse was used last on Android, and not a finger: also on a phone, which has no keys of the app. */
export const keysInUse = () => Platform.OS === 'android' && !!NativeModules.TabletInput?.focusByKeys?.();

/** For a dialog that has come up: lets Escape close it by its `onRequestClose` on Android too. */
export const guardDialogs = () => native?.guardDialogs?.();

/** The `nativeID` for a view that `open({ nativeEvent: { pageX, pageY } })`s its menu at a click with the second mouse button. */
export const useSecondaryClick = open => {
  const id = `menu:${useId()}`;
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!events) return undefined;
    const subscription = events.addListener('secondaryClick', click => {
      if (click.id === id) latest.current({ nativeEvent: { pageX: click.x, pageY: click.y } });
    });
    return () => subscription.remove();
  }, [id]);
  return events ? id : undefined;
};
