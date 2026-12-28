// What the reader's own tools change: size, font, spacing and paper of the text, and how the reader
// behaves. One object in memory for the reader, the builder of its pages and Preferences.
//
// Size and font file are columns of the settings table, the rest keys of the JSON settings. Every
// value is checked when it is read or set: it reaches the page's CSS, and a backup can bring any.
import { useSyncExternalStore } from 'react';
import { getJsonSettings, updateJsonSettings } from '../storage/jsonSettings';
import { forLog } from '../web/hideFromLog';

const PLAIN_FACES = ['system', 'serif', 'kai'];
export const FACES = [...PLAIN_FACES, 'file'];
export const MARGINS = ['narrow', 'normal', 'wide'];
export const PAPERS = ['app', 'white', 'cream', 'parchment', 'green', 'grey', 'night', 'black'];

// Smallest and largest value, and the step of the buttons.
export const RANGES = {
  size: { min: 0.5, max: 3, step: 0.1 },
  line: { min: 1.3, max: 2.2, step: 0.1 },
  para: { min: 0, max: 2, step: 0.2 },
  // Of the first line of a paragraph, in em.
  indent: { min: 0, max: 4, step: 0.5 },
  // More room between the letters, in hundredths of an em.
  letters: { min: 0, max: 20, step: 1 },
};

const oneOf = (list, fallback) => value => list.includes(value) ? value : fallback;
const flag = fallback => value => typeof value === 'boolean' ? value : fallback;
const text = fallback => value => typeof value === 'string' && value !== '' ? value : fallback;
const number = (name, fallback) => value => {
  const { min, max, step } = RANGES[name];
  // Nothing at all would count as 0.
  const given = value === null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(given)) return fallback;
  const parts = step < 1 ? 10 : 1;
  return Math.round(Math.min(max, Math.max(min, given)) * parts) / parts;
};

// Each value: where it is kept, and the check that also names what it is without one.
const VALUES = {
  size: { column: 'fontSize', check: number('size', 1) },
  // While this is off the text has its normal size, and `size` is only remembered.
  customSize: { column: 'useCustomSize', check: Boolean },
  font: { column: 'font', check: text('') },
  fontFamily: { column: 'fontFamily', check: text('Helvetica') },
  // The font is that of the file, or one of the others, which is remembered while the file is used.
  // `face` tells and sets both. Before 0.1.8 there was only the switch for the file.
  fontFile: { column: 'useCustomFont', check: Boolean },
  plainFace: { key: 'readerFace', check: oneOf(PLAIN_FACES, 'system') },
  line: { key: 'readerLine', check: number('line', 1.6) },
  para: { key: 'readerPara', check: number('para', 1) },
  indent: { key: 'readerIndent', check: number('indent', 0) },
  letters: { key: 'readerLetters', check: number('letters', 0) },
  margin: { key: 'readerMargin', check: oneOf(MARGINS, 'normal') },
  // One for the light theme of the app and one for its dark ones.
  paperLight: { key: 'readerPaperLight', check: oneOf(PAPERS, 'app') },
  paperDark: { key: 'readerPaperDark', check: oneOf(PAPERS, 'app') },
  sideTaps: { key: 'readerSideTaps', check: flag(true) },
  keepOn: { key: 'readerKeepOn', check: flag(true) },
  hintSeen: { key: 'readerTapHintSeen', check: flag(false) },
};
const NAMES = Object.keys(VALUES);
const withFace = values => Object.freeze({ ...values, face: values.fontFile ? 'file' : values.plainFace });

export const DEFAULTS = withFace(Object.fromEntries(NAMES.map(name => [name, VALUES[name].check(undefined)])));

/** The values of the text alone, for "Reset". The font file is kept for another time. */
export const TEXT_DEFAULTS = Object.freeze({
  size: DEFAULTS.size,
  customSize: false,
  face: DEFAULTS.face,
  line: DEFAULTS.line,
  para: DEFAULTS.para,
  indent: DEFAULTS.indent,
  letters: DEFAULTS.letters,
  margin: DEFAULTS.margin,
});

/** The size to show the text in, 1 being normal. */
export const textSize = settings => (settings.customSize ? settings.size : 1);

/** The size next to `value` that there is, in the steps of the slider. */
export const nearestSize = value => VALUES.size.check(value);

let state = DEFAULTS;
let source = null; // the SettingsDAO whose values these are
let loading = null;
let early = {}; // changed while the stored values were still on their way
const listeners = new Set();

function show(next) {
  if (NAMES.every(name => next[name] === state[name])) return;
  state = withFace(next);
  listeners.forEach(listener => listener());
}

const fromStorage = (row, json) =>
  Object.fromEntries(
    NAMES.map(name => {
      const { column, key, check } = VALUES[name];
      return [name, check(column ? row[column] : json[key])];
    }),
  );

/** Reads the stored values, and from now on writes to this SettingsDAO: for the start of the app. */
export function loadReaderSettings(settingsDAO) {
  source = settingsDAO;
  early = {};
  loading = Promise.all([settingsDAO.getSettings(), getJsonSettings()]).then(([row, json]) => {
    if (source === settingsDAO) show({ ...fromStorage(row ?? {}, json ?? {}), ...early });
  });
  return loading;
}

/** The settings as they are now, once the stored ones are known: for who builds a page. */
export async function loadedReaderSettings() {
  await loading;
  return state;
}

export const getReaderSettings = () => state;

export function subscribeReaderSettings(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useReaderSettings = () => useSyncExternalStore(subscribeReaderSettings, getReaderSettings);

let waiting = null; // changes that are not written yet, and the promise of their write
let writing = Promise.resolve();

async function write({ row, json }) {
  try {
    if (Object.keys(row).length > 0) await source?.updateSettings(row);
    if (Object.keys(json).length > 0) await updateJsonSettings(json);
    return true;
  } catch (error) {
    console.error('Error saving the reader settings:', forLog(error));
    return false;
  }
}

// One write after the other. What changes meanwhile, as while a slider moves, goes into the next one.
function nextWrite() {
  const changes = { row: {}, json: {} };
  changes.written = writing = writing.then(() => {
    waiting = null;
    return write(changes);
  });
  return changes;
}

/**
 * Changes values: at once for everything that shows them, then in the storage. Resolves to whether
 * they could be stored there.
 */
export function patchReaderSettings(changes) {
  waiting ??= nextWrite();
  const { row, json, written } = waiting;
  const given = { ...changes };
  if ('face' in changes) {
    given.fontFile = changes.face === 'file';
    if (!given.fontFile) given.plainFace = changes.face;
  }
  const next = { ...state };
  NAMES.filter(name => name in given).forEach(name => {
    const { column, key, check } = VALUES[name];
    const value = check(given[name]);
    next[name] = value;
    early[name] = value;
    if (column) row[column] = value;
    else json[key] = value;
  });
  show(next);
  return written;
}
