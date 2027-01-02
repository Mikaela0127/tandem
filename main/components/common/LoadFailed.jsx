import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { IS_TABLET } from '../../utils/tablet';
import { errorText } from '../../utils/errorText';
import { hairline, radius } from '../../utils/tokens';

/** Says that a list could not be loaded, and Retry. `more`: its next page, under what it has. */
export default function LoadFailed({ theme, title, error, onRetry, more = false }) {
  const { t } = useTranslation();
  const { text, detail } = errorText(error, t);
  const card = !more && [
    styles.card,
    IS_TABLET && { maxWidth: 480 },
    { backgroundColor: theme.cardBackground, borderColor: theme.borderColor },
  ];
  return (
    <View style={more ? styles.under : [styles.page, { backgroundColor: theme.backgroundColor }]}>
      <View style={[styles.text, card]}>
        <Text style={[more ? styles.message : styles.title, { color: theme.textColor }]} accessibilityRole="header">
          {title}
        </Text>
        <Text style={[styles.message, { color: theme.secondaryTextColor }]}>{text}</Text>
        {detail ? <Text style={[styles.detail, { color: theme.secondaryTextColor }]}>{detail}</Text> : null}
        <TouchableOpacity
          style={[styles.button, { backgroundColor: theme.accentFill }]}
          onPress={onRetry}
          accessibilityRole="button"
        >
          <Text style={[styles.buttonText, { color: theme.onAccent }]}>{t('general_retry')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  under: { paddingVertical: 20, paddingHorizontal: 20, marginBottom: 20 },
  text: { alignItems: 'center' },
  card: { padding: 24, borderRadius: radius.surface, borderWidth: hairline, maxWidth: '90%' },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 8, textAlign: 'center' },
  message: { fontSize: 14, marginBottom: 8, textAlign: 'center' },
  detail: { fontSize: 12, marginBottom: 8, textAlign: 'center' },
  button: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.controlInner },
  buttonText: { fontWeight: '600' },
});
