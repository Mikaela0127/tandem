import { focusByKeys } from './keyCommands';
import { IS_ANDROID_TABLET } from './tablet';

/**
 * What the search field of the top bar does: `open` shows the search, `setTerm` keeps the text.
 * On an Android tablet the system gives the focus to a field by itself while a keyboard or mouse
 * is used. That must not open the search; a click and typing do.
 */
export const searchFieldEvents = (setTerm, open) =>
  IS_ANDROID_TABLET
    ? {
        onPress: open,
        onFocus: () => {
          if (!focusByKeys()) open();
        },
        onChangeText: text => {
          setTerm(text);
          open();
        },
      }
    : { onFocus: open, onChangeText: setTerm };
