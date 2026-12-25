import { useRef } from 'react';
import { IS_ANDROID_TABLET } from './tablet';

const GAP = 16;

/**
 * Keeps the field being filled in clear of the keyboard, in a dialog that is only as high as
 * the keyboard leaves room for. Android scrolls to it before the dialog has its last height,
 * which on a tablet held sideways left half of the field to see. `scroll` is for the
 * ScrollView, `field(name)` for a field that is a direct child of its content. Both are
 * empty everywhere else.
 */
export function useFieldInView() {
  const state = useRef({ height: 0, bottoms: {}, current: null }).current;
  const view = useRef(null);
  if (!IS_ANDROID_TABLET) return { scroll: null, field: () => null };

  const show = () => {
    const bottom = state.bottoms[state.current];
    if (bottom && state.height) {
      view.current?.scrollTo({ y: Math.max(0, bottom + GAP - state.height), animated: false });
    }
  };
  return {
    scroll: {
      ref: view,
      onLayout: ({ nativeEvent: { layout } }) => {
        // Also when it grows: with the keyboard it is too low for a moment.
        const changed = layout.height !== state.height;
        state.height = layout.height;
        if (changed) show();
      },
    },
    field: name => ({
      onLayout: ({ nativeEvent: { layout } }) => {
        state.bottoms[name] = layout.y + layout.height;
      },
      onFocus: () => {
        state.current = name;
        show();
      },
    }),
  };
}
