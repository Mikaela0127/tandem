import React, { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Modal from './AppModal';
import { EDGE_TO_EDGE } from '../../utils/edgeToEdge';
import { placeOf } from '../../utils/placeOf';
import { placePopover } from '../../utils/placePopover';
import { useDialogInsets } from '../../utils/dialogInsets';
import { dialogShadow, hairline, radius } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';

const LATER = 500;
const ANDROID = Platform.OS === 'android';

/**
 * A panel next to the button that opened it (`anchorRef`), for a tablet. It follows the
 * button when the window changes, and closes if the button is gone by then.
 */
export default function Popover({ visible, onClose, onDismiss, anchorRef, side, width = 320, theme, children }) {
  const window = useWindowDimensions();
  const dialogInsets = useDialogInsets();
  const safeArea = useSafeAreaInsets();
  // Under the system bars like the app, from which the place of the button is taken.
  const insets = EDGE_TO_EDGE ? safeArea : dialogInsets;
  // On Android the height of the window can hold bars that this panel has no part in.
  const [area, setArea] = useState(null);
  const textScale = useTextScale();
  const [anchor, setAnchor] = useState(null);
  const [height, setHeight] = useState(0);
  const close = useRef(onClose);
  close.current = onClose;

  const measure = useCallback(() => {
    const button = anchorRef.current;
    if (!button) {
      close.current();
      return;
    }
    placeOf(button, (x, y, w, h) => {
      if (w > 0 && h > 0) setAnchor({ x, y, width: w, height: h });
      else close.current();
    });
  }, [anchorRef]);

  useEffect(() => {
    if (!visible) {
      setAnchor(null);
      return undefined;
    }
    // After the page under it has taken its new layout.
    const frame = requestAnimationFrame(measure);
    // And once more when a list under it has found its place again.
    const later = setTimeout(measure, LATER);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(later);
    };
  }, [visible, window.width, window.height, textScale, measure]);

  const room = ANDROID ? area : window;
  const place =
    anchor && room && placePopover({ anchor, size: { width, height }, window: room, insets, side });

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent={EDGE_TO_EDGE}
      navigationBarTranslucent={EDGE_TO_EDGE}
      animationType="fade"
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onLayout={ANDROID ? event => setArea(event.nativeEvent.layout) : undefined}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
      />
      {place ? (
        <View
          style={[
            styles.panel,
            {
              left: place.left,
              top: place.top,
              width: place.width,
              maxHeight: place.maxHeight,
              backgroundColor: theme.cardBackground,
              // A shadow shows nothing on a dark page: the edge has to be seen by itself.
              ...(theme.name === 'light'
                ? { borderColor: theme.borderColor }
                : { borderColor: theme.controlSelected, borderWidth: 1 }),
              // Its height is known one layout later.
              opacity: height > 0 ? 1 : 0,
            },
          ]}
          onAccessibilityEscape={onClose}
          accessibilityViewIsModal
        >
          <ScrollView
            style={styles.scroll}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={(_width, contentHeight) => setHeight(Math.ceil(contentHeight) + 2)}
          >
            <Fragment key={textScale}>{children}</Fragment>
          </ScrollView>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    borderRadius: radius.panel,
    borderWidth: hairline,
    ...dialogShadow,
  },
  scroll: { flexGrow: 0, borderRadius: radius.panel },
});
