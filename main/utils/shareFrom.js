import { findNodeHandle } from 'react-native';
import { IS_TABLET } from './tablet';

/**
 * The options for a share sheet that points at the button of `ref`, on an iPad. It stays
 * there when the window changes; without a button iOS puts it in the middle of the window
 * as it was.
 */
export const shareFrom = ref => {
  const anchor = IS_TABLET && ref.current ? findNodeHandle(ref.current) : null;
  return anchor == null ? {} : { anchor };
};
