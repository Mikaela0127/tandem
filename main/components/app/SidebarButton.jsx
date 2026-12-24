import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { setSidebar, useShell } from '../../utils/shell';
import { radius } from '../../utils/tokens';

/** Brings the sidebar back where the reader has put it away; otherwise nothing. */
export default function SidebarButton({ theme }) {
  const { t } = useTranslation();
  if (useShell().kind !== 'hidden') return null;
  return (
    <TouchableOpacity
      style={[styles.button, { backgroundColor: theme.buttonBackground }]}
      onPress={() => setSidebar('full')}
      hitSlop={5}
      accessibilityRole="button"
      accessibilityLabel={t('sidebar_show')}
    >
      <Icon name="menu" size={22} color={theme.iconColor} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 38,
    height: 38,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
});
