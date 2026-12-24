import React, { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Modal from './AppModal';
import { placePopover } from '../../utils/placePopover';
import { useDialogInsets } from '../../utils/dialogInsets';
import { dialogShadow, hairline, radius } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';

const LATER = 500;

/**
 * A panel next to the button that opened it (`anchorRef`), for an iPad. It follows the
 * button when the window changes, and closes if the button is gone by then.
 */
export default function Popover({ visible, onClose, onDismiss, anchorRef, side, width = 320, theme, children }) {
  const window = useWindowDimensions();
  const insets = useDialogInsets();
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
    button.measureInWindow((x, y, w, h) => {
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

  const place =
    anchor && placePopover({ anchor, size: { width, height }, window, insets, side });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onDismiss={onDismiss}>
      <Pressable
        style={StyleSheet.absoluteFill}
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
