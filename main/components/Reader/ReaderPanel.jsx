import React from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEscape } from '../../utils/keyCommands';
import { ShellInset } from '../../utils/shell';
import { backdropColor, dialogShadow, hairline } from '../../utils/tokens';
import { useTextScale, useWindowWidth } from '../../utils/windowSize';

/**
 * One panel of the reader on a tablet (utils/readerPanels.js). It keeps its content while
 * it moves between beside the text, over it and away.
 */
export default function ReaderPanel({ side, panel, onClose, theme, children }) {
  const { t } = useTranslation();
  const window = useWindowWidth();
  // What lies over the text covers the status bar's strip too. The chapters are placed from
  // the top of the window; the right panel is inside the reader, which starts below the strip.
  const { top } = useSafeAreaInsets();
  const seen = panel.where === 'beside' || panel.where === 'over';
  useEscape(onClose, { active: useIsFocused() && seen });
  const cover = { top: side === 'left' ? 0 : -top };
  if (panel.where === 'closed') return null;
  const over = panel.where === 'over';
  return (
    <>
      {over ? (
        <Pressable
          key="backdrop"
          style={[StyleSheet.absoluteFill, styles.backdrop, cover]}
          onPress={onClose}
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
          over && [styles.over, side === 'left' ? styles.overLeft : styles.overRight, cover, { paddingTop: top }],
          panel.where === 'away' && styles.away,
        ]}
        accessibilityViewIsModal={over}
        onAccessibilityEscape={onClose}
      >
        <ShellInset.Provider value={window - panel.width}>{children}</ShellInset.Provider>
      </View>
    </>
  );
}

export const PanelHeader = ({ title, onClose, theme }) => {
  const { t } = useTranslation();
  return (
    <View key={useTextScale()} style={[styles.header, { borderColor: theme.borderColor }]}>
      <Text style={[styles.title, { color: theme.textColor }]} accessibilityRole="header" numberOfLines={1}>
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
  overLeft: { left: 0 },
  overRight: { right: 0 },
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
