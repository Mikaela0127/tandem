// Small shared pieces for the translation screens, styled like CO3's settings screens.

import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { column } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';

export function Header({ theme, title, onBack }) {
  const { t } = useTranslation();
  return (
    <View style={[styles.header, { backgroundColor: theme.headerBackground, borderBottomColor: theme.borderColor }]}>
      <TouchableOpacity onPress={onBack} accessibilityRole="button" accessibilityLabel={t('general_back')}>
        <Icon name="arrow-back" size={24} color={theme.iconColor} />
      </TouchableOpacity>
      <Text style={[styles.headerTitle, { color: theme.textColor }]} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

export function SectionTitle({ theme, icon, children }) {
  return (
    <View style={styles.sectionHeader}>
      {icon ? <Icon name={icon} size={20} color={theme.iconColor} /> : null}
      <Text
        style={[styles.sectionTitle, { color: theme.textColor }, icon ? { marginLeft: 8 } : null]}
        accessibilityRole="header"
      >
        {children}
      </Text>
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
      accessibilityState={{ checked: Boolean(selected), disabled }}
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

export function Button({ theme, title, onPress, disabled, busy, kind = 'primary', icon, accessibilityRole = 'button' }) {
  const primary = kind === 'primary';
  return (
    <TouchableOpacity
      style={[
        styles.button,
        primary
          ? { backgroundColor: theme.accentFill }
          : { backgroundColor: theme.inputBackground, borderColor: theme.borderColor, borderWidth: 1 },
        (disabled || busy) && { opacity: 0.5 },
      ]}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole={accessibilityRole}
      // Android reads a busy control without a label as "busy" alone.
      accessibilityLabel={title}
      accessibilityState={{ busy: Boolean(busy) }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={primary ? theme.onAccent : theme.primaryColor} style={{ marginRight: 8 }} />
      ) : icon ? (
        <Icon name={icon} size={18} color={primary ? theme.onAccent : theme.primaryColor} style={{ marginRight: 8 }} />
      ) : null}
      <Text style={[styles.buttonText, { color: primary ? theme.onAccent : theme.primaryColor }]}>{title}</Text>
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
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: hairline },
  headerTitle: { fontSize: 24, fontWeight: '600', marginLeft: 16, flexShrink: 1 },
  content: { padding: 16, paddingBottom: 48, ...column },
  section: { marginBottom: 24, paddingBottom: 16, borderBottomWidth: hairline },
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
    borderRadius: radius.controlInner,
    marginVertical: 6,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  message: { borderRadius: radius.inset, borderWidth: hairline, padding: 12, marginVertical: 8 },
  card: { borderRadius: radius.surface, borderWidth: hairline, padding: 14, marginBottom: 10 },
  input: { borderWidth: hairline, borderRadius: radius.controlInner, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  label: { fontSize: 15, fontWeight: '500', marginBottom: 6, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center' },
  badge: { borderRadius: radius.pill, paddingHorizontal: 6, paddingVertical: 2, marginRight: 6, marginTop: 4 },
});
