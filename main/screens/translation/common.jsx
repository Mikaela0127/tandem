// Small shared pieces for the translation screens, styled like CO3's settings screens.

import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';

export function Header({ theme, title, onBack }) {
  return (
    <View style={[styles.header, { backgroundColor: theme.headerBackground, borderBottomColor: theme.borderColor }]}>
      <TouchableOpacity onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
        <Icon name="arrow-back" size={24} color={theme.iconColor} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: theme.textColor }]}>{title}</Text>
    </View>
  );
}

export function SectionTitle({ theme, icon, children }) {
  return (
    <View style={styles.sectionHeader}>
      {icon ? <Icon name={icon} size={20} color={theme.iconColor} /> : null}
      <Text style={[styles.sectionTitle, { color: theme.textColor }, icon ? { marginLeft: 8 } : null]}>{children}</Text>
    </View>
  );
}

export function RadioRow({ theme, selected, label, detail, onPress, disabled }) {
  return (
    <TouchableOpacity
      style={[styles.radioRow, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
    >
      <Icon
        name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
        size={22}
        color={selected ? theme.primaryColor : theme.iconColor}
      />
      <View style={styles.radioText}>
        <Text style={[styles.radioLabel, { color: theme.textColor }]}>{label}</Text>
        {detail ? <Text style={[styles.small, { color: theme.secondaryTextColor }]}>{detail}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

export function Button({ theme, title, onPress, disabled, busy, kind = 'primary', icon }) {
  const primary = kind === 'primary';
  return (
    <TouchableOpacity
      style={[
        styles.button,
        primary
          ? { backgroundColor: theme.primaryColor }
          : { backgroundColor: theme.inputBackground, borderColor: theme.borderColor, borderWidth: 1 },
        (disabled || busy) && { opacity: 0.5 },
      ]}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
    >
      {busy ? (
        <ActivityIndicator size="small" color={primary ? '#fff' : theme.primaryColor} style={{ marginRight: 8 }} />
      ) : icon ? (
        <Icon name={icon} size={18} color={primary ? '#fff' : theme.primaryColor} style={{ marginRight: 8 }} />
      ) : null}
      <Text style={[styles.buttonText, { color: primary ? '#fff' : theme.primaryColor }]}>{title}</Text>
    </TouchableOpacity>
  );
}

export function Message({ theme, kind = 'info', children }) {
  const warn = kind === 'warn';
  return (
    <View
      style={[
        styles.message,
        { backgroundColor: warn ? theme.warningMessageBackground : theme.inputBackground, borderColor: theme.borderColor },
      ]}
    >
      <Text style={{ color: warn ? theme.warningMessageTextColor : theme.textColor, fontSize: 14 }}>{children}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  headerTitle: { fontSize: 24, fontWeight: 'bold', marginLeft: 16, flexShrink: 1 },
  content: { padding: 16, paddingBottom: 48 },
  section: { marginBottom: 24, paddingBottom: 16, borderBottomWidth: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '600' },
  paragraph: { fontSize: 15, lineHeight: 22, marginBottom: 12 },
  small: { fontSize: 13, lineHeight: 18 },
  radioRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  radioText: { marginLeft: 12, flex: 1 },
  radioLabel: { fontSize: 16 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginVertical: 6,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  message: { borderRadius: 10, borderWidth: 1, padding: 12, marginVertical: 8 },
  card: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 10 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  label: { fontSize: 15, fontWeight: '500', marginBottom: 6, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  badge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, marginRight: 6, marginTop: 4 },
});
