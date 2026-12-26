// `t` with the app's English words, for tests of what the reader sees.
import strings from '../../languages/en.json';

export const t = (key, values = {}) => {
  const text = (values.count === 1 && strings[`${key}_one`]) || (strings[key] ?? strings[`${key}_other`]);
  if (text === undefined) throw new Error(`No English text for ${key}`);
  return text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]);
};
