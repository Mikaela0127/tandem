import React, { createContext, useContext, useRef } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useScreenReaderFocus } from '../../utils/accessibility';
import { useJustChanged } from '../../utils/justChanged';
import { useEscape } from '../../utils/keyCommands';
import { ShellInset } from '../../utils/shell';
import { IS_TABLET } from '../../utils/tablet';
import { useBack } from '../../utils/useBack';
import { backdropColor, dialogShadow, hairline } from '../../utils/tokens';
import { useTextScale, useWindowWidth } from '../../utils/windowSize';

// Whether the panel lies over the text.
const OverText = createContext(false);

/**
 * One panel of the reader (utils/readerPanels.js). It keeps its content while
 * it moves between beside the text, over it and away. `besideOther`: the other panel is open
 * beside the text.
 */
export default function ReaderPanel({ side, panel, besideOther = false, onClose, theme, children }) {
  const { t } = useTranslation();
  const window = useWindowWidth();
  // What lies over the text covers the status bar's strip too. The chapters are placed from
  // the top of the window; the right panel is inside the reader, which starts below the strip.
  const { top, left, right } = useSafeAreaInsets();
  const open = useIsFocused() && (panel.where === 'beside' || panel.where === 'over');
  useEscape(onClose, { active: open });
  useBack(onClose, open);
  // The camera of an Android tablet can lie at the left or right edge; the reader keeps clear
  // of it. A panel over the text goes to the edge, with its content beside the camera.
  const inside = side === 'right';
  const cover = { top: inside ? -top : 0, left: inside && !besideOther ? -left : 0, right: inside ? -right : 0 };
  const justOpened = useJustChanged(panel.where);
  if (panel.where === 'closed') return null;
  const over = panel.where === 'over';
  return (
    <>
      {over ? (
        <Pressable
          key="backdrop"
          style={[StyleSheet.absoluteFill, styles.backdrop, cover]}
          onPress={() => {
            if (!justOpened()) onClose();
          }}
          accessibilityRole="button"
          accessibilityLabel={t('general_close')}
        />
      ) : null}
      <View
        key="panel"
        style={[
          styles.panel,
          { width: panel.width, backgroundColor: theme.backgroundColor, borderColor: theme.borderColor },
          side === 'left' ? styles.left : styles.right,
          over && [
            styles.over,
            cover,
            // On a phone the strip of the status bar stays the dimmed page's.
            IS_TABLET ? { paddingTop: top } : { top },
            panel.width >= window - left - right
              ? { width: 'auto', paddingLeft: left, paddingRight: right }
              : side === 'left'
                ? { width: panel.width + left, right: 'auto', paddingLeft: left }
                : { width: panel.width + right, left: 'auto', paddingRight: right },
          ],
          panel.where === 'away' && styles.away,
        ]}
        accessibilityViewIsModal={over}
        onAccessibilityEscape={onClose}
      >
        <OverText.Provider value={over}>
          <ShellInset.Provider value={window - panel.width}>{children}</ShellInset.Provider>
        </OverText.Provider>
      </View>
    </>
  );
}

export const PanelHeader = ({ title, onClose, theme }) => {
  const { t } = useTranslation();
  const words = useRef(null);
  // The text under the panel is out of a screen reader's reach then.
  useScreenReaderFocus(words, useContext(OverText));
  return (
    <View key={useTextScale()} style={[styles.header, { borderColor: theme.borderColor }]}>
      <Text ref={words} style={[styles.title, { color: theme.textColor }]} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      <TouchableOpacity
        style={styles.close}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('general_close')}
      >
        <Icon name="close" size={22} color={theme.iconColor} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  panel: { overflow: 'hidden' },
  left: { borderRightWidth: hairline },
  right: { borderLeftWidth: hairline },
  over: { position: 'absolute', top: 0, bottom: 0, zIndex: 2, overflow: 'visible', ...dialogShadow },
  away: { display: 'none' },
  backdrop: { backgroundColor: backdropColor, zIndex: 1 },
  // As high as the bar over the text.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingLeft: 20,
    paddingRight: 8,
    borderBottomWidth: hairline,
  },
  title: { flex: 1, fontSize: 18, fontWeight: '600' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
