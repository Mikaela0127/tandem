import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';

/** A line of a menu in a popover. */
export function MenuRow({ icon, label, color, theme, onPress, trailing }) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      {icon ? <Icon name={icon} size={20} color={color ?? theme.iconColor} /> : null}
      <Text style={[styles.text, { color: color ?? theme.textColor }]}>{label}</Text>
      {trailing ? <Icon name={trailing} size={20} color={theme.placeholderColor} /> : null}
    </TouchableOpacity>
  );
}

/** What the menu is about. */
export function MenuTitle({ children, theme }) {
  return (
    <Text
      style={[styles.title, { color: theme.secondaryTextColor }]}
      numberOfLines={2}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 44 },
  text: { flex: 1, fontSize: 16 },
  title: { fontSize: 13, fontWeight: '600', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
});
