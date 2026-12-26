// What the reader's own tools change: size, font, spacing and paper of the text, and how the reader
// behaves. One object in memory for the reader, the builder of its pages and Preferences.
//
// Size and font file are columns of the settings table, the rest keys of the JSON settings. Every
// value is checked when it is read or set: it reaches the page's CSS, and a backup can bring any.
import { useSyncExternalStore } from 'react';
import { getJsonSettings, updateJsonSettings } from '../storage/jsonSettings';

export const FACES = ['system', 'serif', 'kai', 'file'];
export const MARGINS = ['narrow', 'normal', 'wide'];
export const PAPERS = ['app', 'white', 'cream', 'parchment', 'green', 'grey', 'night', 'black'];

// Smallest and largest value, and the step of the buttons.
export const RANGES = {
  size: { min: 0.5, max: 3, step: 0.1 },
  line: { min: 1.3, max: 2.2, step: 0.1 },
  para: { min: 0, max: 2, step: 0.2 },
};

const oneOf = (list, fallback) => value => list.includes(value) ? value : fallback;
const flag = fallback => value => typeof value === 'boolean' ? value : fallback;
const text = fallback => value => typeof value === 'string' && value !== '' ? value : fallback;
const number = (name, fallback) => value => {
  const { min, max } = RANGES[name];
  // Nothing at all would count as 0.
  const given = value === null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(given)) return fallback;
  return Math.round(Math.min(max, Math.max(min, given)) * 10) / 10;
};

// Each value: where it is kept, and the check that also names what it is without one.
const VALUES = {
  size: { column: 'fontSize', check: number('size', 1) },
  // While this is off the text has its normal size, and `size` is only remembered.
  customSize: { column: 'useCustomSize', check: Boolean },
  font: { column: 'font', check: text('') },
  fontFamily: { column: 'fontFamily', check: text('Helvetica') },
  face: { key: 'readerFace', check: oneOf(FACES, 'system') },
  line: { key: 'readerLine', check: number('line', 1.6) },
  para: { key: 'readerPara', check: number('para', 1) },
  margin: { key: 'readerMargin', check: oneOf(MARGINS, 'normal') },
  // One for the light theme of the app and one for its dark ones.
  paperLight: { key: 'readerPaperLight', check: oneOf(PAPERS, 'app') },
  paperDark: { key: 'readerPaperDark', check: oneOf(PAPERS, 'app') },
  sideTaps: { key: 'readerSideTaps', check: flag(true) },
  keepOn: { key: 'readerKeepOn', check: flag(true) },
  hintSeen: { key: 'readerTapHintSeen', check: flag(false) },
};
const NAMES = Object.keys(VALUES);

export const DEFAULTS = Object.freeze(Object.fromEntries(NAMES.map(name => [name, VALUES[name].check(undefined)])));

/** The values of the text alone, for "Reset". The font file is kept for another time. */
export const TEXT_DEFAULTS = Object.freeze({
  size: DEFAULTS.size,
  customSize: false,
  face: DEFAULTS.face,
  line: DEFAULTS.line,
  para: DEFAULTS.para,
  margin: DEFAULTS.margin,
});

/** The size to show the text in, 1 being normal. */
export const textSize = settings => (settings.customSize ? settings.size : 1);

let state = DEFAULTS;
let source = null; // the SettingsDAO whose values these are
let loading = null;
let early = {}; // changed while the stored values were still on their way
const listeners = new Set();

function show(next) {
  if (NAMES.every(name => next[name] === state[name])) return;
  state = Object.freeze(next);
  listeners.forEach(listener => listener());
}

function fromStorage(row, json) {
  // Before 0.1.8 there was only the switch for a font file.
  const face = json.readerFace ?? (row.useCustomFont ? 'file' : undefined);
  const stored = { ...json, readerFace: face };
  return Object.fromEntries(
    NAMES.map(name => {
      const { column, key, check } = VALUES[name];
      return [name, check(column ? row[column] : stored[key])];
    }),
  );
}

/** Reads the stored values, once for each SettingsDAO. */
export function loadReaderSettings(settingsDAO) {
  if (settingsDAO === source) return loading;
  source = settingsDAO;
  early = {};
  loading = Promise.all([settingsDAO.getSettings(), getJsonSettings()]).then(([row, json]) => {
    if (source === settingsDAO) show({ ...fromStorage(row ?? {}, json ?? {}), ...early });
    return state;
  });
  return loading;
}

export const getReaderSettings = () => state;

export function subscribeReaderSettings(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useReaderSettings = () => useSyncExternalStore(subscribeReaderSettings, getReaderSettings);

let waiting = null; // changes that are not written yet
let writing = Promise.resolve();

// One write after the other. What changes meanwhile, as while a slider moves, goes into the next one.
async function writeWaiting() {
  if (!waiting) return;
  const { row, json } = waiting;
  waiting = null;
  try {
    if (Object.keys(row).length > 0) await source?.updateSettings(row);
    if (Object.keys(json).length > 0) await updateJsonSettings(json);
  } catch (error) {
    console.error('Error saving the reader settings:', error);
  }
}

/** Changes values: at once for everything that shows them, then in the storage. */
export function patchReaderSettings(changes) {
  const row = { ...waiting?.row };
  const json = { ...waiting?.json };
  const next = { ...state };
  NAMES.filter(name => name in changes).forEach(name => {
    const { column, key, check } = VALUES[name];
    const value = check(changes[name]);
    next[name] = value;
    early[name] = value;
    if (column) row[column] = value;
    else json[key] = value;
  });
  // Follows the font, for a backup that an earlier version opens.
  if ('face' in changes) row.useCustomFont = next.face === 'file';
  waiting = { row, json };
  show(next);
  writing = writing.then(writeWaiting);
  return writing;
}
