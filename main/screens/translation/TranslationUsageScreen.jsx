// Settings > Translation > Usage (design 10, "Afterwards"): calls, tokens or characters
// and the estimated cost per provider and model, by month, from translation_usage.
// Computed on the device at list price (usage.ts).

import React, { useCallback, useContext, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppContext } from '../../app';
import { usageTotals } from '../../translation/cache';
import { translationCache } from '../../translation/cacheDb';
import { presetName } from '../../translation/presetText';
import { PRESETS } from '../../translation/providers/presets';
import { allowanceLines, readAllowance } from './allowanceText';
import { formatAmount, formatCount, monthRanges, usageRows } from '../../translation/usage';
import { Header, Message, SectionTitle, styles } from './common';

const MONTHS = 12;

function formatCost(t, cost, currency) {
  const key = currency === 'CNY' ? 'translation_cost_amount_cny' : 'translation_cost_amount_usd';
  return t(key, { amount: formatAmount(cost) });
}

function monthLabel(language, year, month) {
  try {
    return new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long' }).format(new Date(year, month - 1, 1));
  } catch {
    return `${year}-${String(month).padStart(2, '0')}`;
  }
}

// A free preset's allowance in its current period, for presets with recorded use in it.
function AllowanceCard({ theme, t, item }) {
  const lines = allowanceLines(t, item.allowance);
  const secondary = { color: theme.secondaryTextColor };
  return (
    <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
      <Text style={[local.name, { color: theme.textColor }]}>{presetName(item.preset, t)}</Text>
      <Text style={[styles.small, local.line, { color: theme.textColor }]}>{lines.used}</Text>
      <Text style={[styles.small, local.line, secondary]}>{lines.limit}</Text>
    </View>
  );
}

function UsageCard({ theme, t, row }) {
  const name = row.custom
    ? t('translation_usage_custom')
    : row.presetName
      ? presetName({ id: row.providerId, name: row.presetName }, t)
      : row.providerId;
  const cost = row.free
    ? t('translation_usage_free')
    : row.cost == null || row.currency == null
      ? t('translation_usage_price_unknown')
      : t('translation_usage_cost', { amount: formatCost(t, row.cost, row.currency) });
  const amounts =
    row.unit === 'characters'
      ? t('translation_usage_characters', { chars: formatCount(row.characters) })
      : row.cachedInputTokens > 0
        ? t('translation_usage_tokens_cached', {
            input: formatCount(row.inputTokens),
            cached: formatCount(row.cachedInputTokens),
            output: formatCount(row.outputTokens),
          })
        : t('translation_usage_tokens', { input: formatCount(row.inputTokens), output: formatCount(row.outputTokens) });
  const secondary = { color: theme.secondaryTextColor };
  return (
    <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
      <Text style={[local.name, { color: theme.textColor }]}>{name}</Text>
      <Text style={[styles.small, local.line, secondary]}>{row.model}</Text>
      <Text style={[styles.small, local.line, secondary]}>
        {t('translation_usage_calls', { calls: row.calls })} · {amounts}
      </Text>
      <Text style={[local.cost, { color: theme.textColor }]}>{cost}</Text>
      {row.priceRead ? (
        <Text style={[styles.small, local.line, secondary]}>{t('translation_usage_price_read', { date: row.priceRead })}</Text>
      ) : null}
      {row.freeTier && row.cost != null && row.cost > 0 ? (
        <Text style={[styles.small, local.line, secondary]}>{t('translation_usage_free_tier')}</Text>
      ) : null}
    </View>
  );
}

export default function TranslationUsageScreen() {
  const { currentTheme: theme } = useContext(AppContext);
  const { t, i18n } = useTranslation();
  const navigation = useNavigation();
  const [months, setMonths] = useState(null); // null while loading
  const [allowances, setAllowances] = useState([]);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    try {
      const db = await translationCache();
      const out = [];
      for (const range of monthRanges(new Date(), MONTHS)) {
        const summary = usageRows(await usageTotals(db, { since: range.since, until: range.until }));
        if (summary.rows.length) out.push({ ...range, ...summary });
      }
      const now = new Date();
      const free = [];
      for (const preset of PRESETS) {
        const allowance = preset.free ? await readAllowance(db, preset, now) : null;
        if (allowance && allowance.used > 0) free.push({ preset, allowance });
      }
      if (id !== loadId.current) return;
      setMonths(out);
      setAllowances(free);
      setError('');
    } catch {
      if (id !== loadId.current) return;
      setMonths([]);
      setError(t('translation_advice_unknown'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={t('translation_usage_title')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.paragraph, { color: theme.secondaryTextColor }]}>{t('translation_usage_note')}</Text>
        {error ? (
          <Message theme={theme} kind="warn">
            {error}
          </Message>
        ) : null}
        {months == null ? <ActivityIndicator color={theme.primaryColor} style={local.spinner} /> : null}
        {months && months.length === 0 && !error ? (
          <Message theme={theme}>{t('translation_usage_empty')}</Message>
        ) : null}
        {allowances.length ? (
          <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
            <SectionTitle theme={theme} icon="redeem">
              {t('translation_usage_allowances')}
            </SectionTitle>
            {allowances.map(item => (
              <AllowanceCard key={item.preset.id} theme={theme} t={t} item={item} />
            ))}
          </View>
        ) : null}
        {(months ?? []).map(month => (
          <View key={`${month.year}-${month.month}`} style={[styles.section, { borderBottomColor: theme.borderColor }]}>
            <SectionTitle theme={theme} icon="bar-chart">
              {monthLabel(i18n.language, month.year, month.month)}
            </SectionTitle>
            {month.rows.map(row => (
              <UsageCard key={`${row.providerId}\n${row.model}`} theme={theme} t={t} row={row} />
            ))}
            {month.totals.length ? (
              <Text style={[local.total, { color: theme.textColor }]}>
                {t('translation_usage_total', {
                  amounts: month.totals.map(s => formatCost(t, s.cost, s.currency)).join(' · '),
                })}
              </Text>
            ) : null}
            {month.unknownCost ? (
              <Text style={[styles.small, { color: theme.secondaryTextColor }]}>{t('translation_usage_total_unknown')}</Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  name: { fontSize: 16, fontWeight: '600' },
  line: { marginTop: 4 },
  cost: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  total: { fontSize: 15, fontWeight: '600', marginTop: 4, marginBottom: 4 },
  spinner: { marginVertical: 24 },
});
