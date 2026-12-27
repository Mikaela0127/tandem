import { focusByKeys } from './keyCommands';
import { IS_ANDROID_TABLET } from './tablet';

/**
 * What the search field of the top bar does: `open` shows the search page, `setTerm` keeps its
 * words, which start as the ones the field shows: `words`.
 * On an Android tablet the system gives the focus to a field by itself while a keyboard or mouse
 * is used. That must not open the search; a click and typing do.
 */
export const searchFieldEvents = (setTerm, open, words) => {
  const start = () => {
    setTerm(words);
    open();
  };
  return IS_ANDROID_TABLET
    ? {
        onPress: start,
        onFocus: () => {
          if (!focusByKeys()) start();
        },
        onChangeText: text => {
          setTerm(text);
          open();
        },
      }
    : { onFocus: start, onChangeText: setTerm };
};
