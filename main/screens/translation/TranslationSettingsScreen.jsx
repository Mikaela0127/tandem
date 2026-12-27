// Settings > Translation: saved providers, the one in use, the target script (design
// section 12), "Translate tags" (11.1), "Translate search results", the cost threshold (section 10) and the usage
// and storage screens. Keys are never read here, only whether one is saved.

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AppContext } from '../../app';
import { IS_TABLET } from '../../utils/tablet';
import { switchColors } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import { deleteProviderConfig, loadTranslationSettings, setActiveConfig, setTargetLang } from '../../translation/configStore';
import { hasKey } from '../../translation/keys';
import { presetName } from '../../translation/presetText';
import { findPreset } from '../../translation/providers/registry';
import { loadReaderPrefs, updateReaderPrefs } from '../../translation/readerPrefs';
import { keyRequired } from '../../translation/setup';
import { forgetRuntime } from '../../translation/runtime';
import { providerIdFor } from '../../translation/cache';
import { pricingFor } from '../../translation/pricing';
import { parseCostThreshold, parseMonthlyBudget } from '../../translation/usage';
import { Button, Header, Message, RadioRow, SectionTitle, styles } from './common';

const CURRENCIES = ['USD', 'CNY'];

function LinkRow({ theme, icon, label, detail, onPress }) {
  return (
    <TouchableOpacity style={local.linkRow} onPress={onPress} accessibilityRole="button">
      <Icon name={icon} size={22} color={theme.iconColor} />
      <View style={styles.radioText}>
        <Text style={[styles.radioLabel, { color: theme.textColor }]}>{label}</Text>
        {detail ? <Text style={[styles.small, { color: theme.secondaryTextColor }]}>{detail}</Text> : null}
      </View>
      <Icon name="chevron-right" size={22} color={theme.iconColor} />
    </TouchableOpacity>
  );
}

// A budget of 0 (none) shows as an empty field.
const budgetShown = b => ({ USD: b.USD ? String(b.USD) : '', CNY: b.CNY ? String(b.CNY) : '' });

export default function TranslationSettingsScreen() {
  const textScale = useTextScale();
  const { currentTheme: theme } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [settings, setSettings] = useState(null);
  const [keyState, setKeyState] = useState({});
  const [error, setError] = useState('');
  const [threshold, setThreshold] = useState(null); // saved costThreshold
  const [thresholdText, setThresholdText] = useState({ USD: '', CNY: '' });
  const [costError, setCostError] = useState('');
  const [budget, setBudget] = useState(null); // saved monthlyBudget; 0 is none
  const [budgetText, setBudgetText] = useState({ USD: '', CNY: '' });
  const [translateTags, setTranslateTags] = useState(null); // saved translateTags
  // Saved translateResults, resultsScope and resultsConfigId.
  const [results, setResults] = useState(null);

  const loadThreshold = useCallback(async () => {
    try {
      const prefs = await loadReaderPrefs();
      setTranslateTags(prefs.translateTags);
      setResults({ on: prefs.translateResults, scope: prefs.resultsScope, configId: prefs.resultsConfigId });
      setThreshold(prefs.costThreshold);
      setThresholdText({ USD: String(prefs.costThreshold.USD), CNY: String(prefs.costThreshold.CNY) });
      setBudget(prefs.monthlyBudget);
      setBudgetText(budgetShown(prefs.monthlyBudget));
      setCostError('');
    } catch {
      setCostError(t('translation_advice_unknown'));
    }
  }, [t]);

  // Saves one currency's threshold; text that is not an amount from 0 to 1000 is
  // replaced by the saved value. Submitting a single-line field also blurs it.
  const commitThreshold = async currency => {
    if (!threshold) return;
    const showSaved = saved => setThresholdText(s => ({ ...s, [currency]: String(saved[currency]) }));
    const value = parseCostThreshold(thresholdText[currency]);
    if (value == null) {
      showSaved(threshold);
      setCostError(t('translation_cost_invalid'));
      return;
    }
    setCostError('');
    if (value === threshold[currency]) {
      showSaved(threshold);
      return;
    }
    try {
      const prefs = await updateReaderPrefs(p => {
        p.costThreshold[currency] = value;
      });
      setThreshold(prefs.costThreshold);
      showSaved(prefs.costThreshold);
    } catch {
      showSaved(threshold);
      setCostError(t('translation_save_failed'));
    }
  };

  // Saves one currency's monthly budget; empty is none. Bad text shows the saved one.
  const commitBudget = async currency => {
    if (!budget) return;
    const showSaved = saved => setBudgetText(s => ({ ...s, [currency]: budgetShown(saved)[currency] }));
    const value = parseMonthlyBudget(budgetText[currency]);
    if (value == null) {
      showSaved(budget);
      setCostError(t('translation_budget_invalid'));
      return;
    }
    setCostError('');
    if (value === budget[currency]) {
      showSaved(budget);
      return;
    }
    try {
      const prefs = await updateReaderPrefs(p => {
        p.monthlyBudget[currency] = value;
      });
      setBudget(prefs.monthlyBudget);
      showSaved(prefs.monthlyBudget);
    } catch {
      showSaved(budget);
      setCostError(t('translation_save_failed'));
    }
  };

  // Leaving with an amount field still focused: Back is outside the ScrollView, so the
  // tap does not end editing first, and the field's onBlur arrives after the screen is
  // gone. Commit both fields here instead, with the latest text (the writes finish after
  // the screen unmounts). An unchanged field writes nothing.
  const commits = useRef(null);
  commits.current = { commitThreshold, commitBudget };
  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        for (const currency of CURRENCIES) {
          commits.current.commitThreshold(currency);
          commits.current.commitBudget(currency);
        }
      }),
    [navigation],
  );

  // "Translate search results": off by default. `change` sets fields of the saved
  // prefs; the screen shows what was saved.
  const changeResults = async change => {
    const before = results;
    try {
      const prefs = await updateReaderPrefs(change);
      setResults({ on: prefs.translateResults, scope: prefs.resultsScope, configId: prefs.resultsConfigId });
    } catch {
      setResults(before);
      setError(t('translation_save_failed'));
    }
  };

  // What a configuration costs, for the provider choice of search results.
  const costLabel = config => {
    const pricing = pricingFor(providerIdFor(config), config.model);
    if (!pricing) return '';
    if (pricing.free) return t('translation_results_cost_free');
    if (pricing.freeTier) return t('translation_results_cost_allowance');
    return t('translation_results_cost_paid');
  };

  // Off by default (decision D4); on, tags are translated with the provider in use.
  const toggleTags = async value => {
    setTranslateTags(value);
    try {
      const prefs = await updateReaderPrefs(p => {
        p.translateTags = value;
      });
      setTranslateTags(prefs.translateTags);
    } catch {
      setTranslateTags(!value);
      setError(t('translation_save_failed'));
    }
  };

  const reload = useCallback(async () => {
    try {
      const s = await loadTranslationSettings();
      const states = {};
      for (const c of s.configs) {
        const preset = findPreset(c.presetId);
        const required = !!preset && keyRequired(preset);
        // A service of the reader's own can have a key without needing one.
        const saved = (required || preset?.group === 'custom') && (await hasKey(c));
        states[c.id] = saved ? 'saved' : required ? 'missing' : 'none';
      }
      setSettings(s);
      setKeyState(states);
      setError('');
    } catch {
      setError(t('translation_advice_unknown'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      reload();
      loadThreshold();
    }, [reload, loadThreshold]),
  );

  // The error is set after the reload, which clears any earlier one when it succeeds.
  const run = async fn => {
    let failed = false;
    try {
      await fn();
    } catch {
      failed = true;
    }
    await reload();
    if (failed) setError(t('translation_save_failed'));
  };

  const confirmRemove = (config, name) => {
    Alert.alert(t('translation_settings_remove_title', { name }), t('translation_settings_remove_message'), [
      { text: t('general_cancel'), style: 'cancel' },
      { text: t('translation_settings_remove'), style: 'destructive', onPress: () => run(() => deleteProviderConfig(config.id)) },
    ]);
  };

  const keyLabel = state =>
    state === 'saved'
      ? t('translation_settings_key_saved')
      : state === 'missing'
        ? t('translation_settings_key_missing')
        : t('translation_settings_no_key_needed');

  return (
    <SafeAreaView key={textScale} style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={t('translation_settings_title')} onBack={() => navigation.goBack()} />
      <ScrollView automaticallyAdjustKeyboardInsets={IS_TABLET} contentContainerStyle={styles.content}>
        <Text style={[styles.paragraph, { color: theme.secondaryTextColor }]}>{t('translation_stance')}</Text>
        {error ? <Message theme={theme} kind="warn">{error}</Message> : null}

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="translate">
            {t('translation_settings_provider')}
          </SectionTitle>
          {settings && settings.configs.length === 0 ? (
            <Text style={[styles.paragraph, { color: theme.secondaryTextColor }]}>{t('translation_settings_none')}</Text>
          ) : null}
          {(settings?.configs ?? []).map(config => {
            const preset = findPreset(config.presetId);
            const name = preset ? presetName(preset, t) : config.presetId;
            const active = settings.activeId === config.id;
            return (
              <View
                key={config.id}
                style={[
                  styles.card,
                  { backgroundColor: theme.cardBackground, borderColor: active ? theme.primaryColor : theme.borderColor },
                  active && local.activeCard,
                ]}
              >
                <View style={styles.row}>
                  <Text style={{ color: theme.textColor, fontSize: 16, fontWeight: '600', flex: 1 }}>{name}</Text>
                  {active ? (
                    <Text style={{ color: theme.primaryColor, fontSize: 13, fontWeight: '600' }}>
                      {t('translation_settings_active')}
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.small, { color: theme.secondaryTextColor, marginTop: 4 }]}>
                  {config.model} · {keyLabel(keyState[config.id])}
                </Text>
                <View style={[styles.row, { marginTop: 8 }]}>
                  {!active ? (
                    <TouchableOpacity style={{ marginRight: 20 }} onPress={() =>
                        run(async () => {
                          await setActiveConfig(config.id);
                          forgetRuntime(config.id); // chosen again: a stopped queue starts afresh
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`${t('translation_settings_use')} ${name}`}
                    >
                      <Text style={{ color: theme.primaryColor, fontSize: 15 }}>{t('translation_settings_use')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={{ marginRight: 20 }}
                    onPress={() => navigation.push('TranslationSetup', { configId: config.id })}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('translation_settings_edit')} ${name}`}
                  >
                    <Text style={{ color: theme.primaryColor, fontSize: 15 }}>{t('translation_settings_edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => confirmRemove(config, name)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('translation_settings_remove')} ${name}`}
                  >
                    <Text style={{ color: theme.warningTextColor ?? theme.primaryColor, fontSize: 15 }}>
                      {t('translation_settings_remove')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
          <Button
            theme={theme}
            icon="add"
            kind={settings && settings.configs.length ? 'secondary' : 'primary'}
            title={settings && settings.configs.length ? t('translation_settings_add') : t('translation_settings_setup')}
            onPress={() => navigation.push('TranslationSetup', {})}
          />
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="language">
            {t('translation_settings_target')}
          </SectionTitle>
          {['zh-Hans', 'zh-Hant'].map(target => (
            <RadioRow
              key={target}
              theme={theme}
              selected={settings?.target === target}
              label={t(target === 'zh-Hans' ? 'translation_target_hans' : 'translation_target_hant')}
              onPress={() => run(() => setTargetLang(target))}
            />
          ))}
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="local-offer">
            {t('translation_tags_section')}
          </SectionTitle>
          <View style={styles.row}>
            <View style={local.switchText}>
              <Text style={[styles.radioLabel, { color: theme.textColor }]}>{t('translation_tags_switch')}</Text>
              <Text style={[styles.small, { color: theme.secondaryTextColor }]}>{t('translation_tags_note')}</Text>
            </View>
            <Switch
              value={translateTags === true}
              disabled={translateTags == null}
              onValueChange={toggleTags}
              accessibilityLabel={t('translation_tags_switch')}
              {...switchColors(theme)}
            />
          </View>
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="search">
            {t('translation_results_section')}
          </SectionTitle>
          <View style={styles.row}>
            <View style={local.switchText}>
              <Text style={[styles.radioLabel, { color: theme.textColor }]}>{t('translation_results_switch')}</Text>
              <Text style={[styles.small, { color: theme.secondaryTextColor }]}>{t('translation_results_note')}</Text>
            </View>
            <Switch
              value={results?.on === true}
              disabled={results == null}
              onValueChange={value => {
                if (value) forgetRuntime(results?.configId ?? settings?.activeId); // a stopped queue starts afresh
                setResults(r => ({ ...r, on: value }));
                changeResults(p => {
                  p.translateResults = value;
                });
              }}
              accessibilityLabel={t('translation_results_switch')}
              {...switchColors(theme)}
            />
          </View>
          {results?.on ? (
            <>
              <Text style={[styles.label, local.thresholdLabel, { color: theme.textColor }]}>
                {t('translation_results_scope')}
              </Text>
              {['titles', 'titles_summaries'].map(scope => (
                <RadioRow
                  key={scope}
                  theme={theme}
                  selected={results.scope === scope}
                  label={t(scope === 'titles' ? 'translation_results_scope_titles' : 'translation_results_scope_summaries')}
                  onPress={() =>
                    changeResults(p => {
                      p.resultsScope = scope;
                    })
                  }
                />
              ))}
              <Text style={[styles.label, local.thresholdLabel, { color: theme.textColor }]}>
                {t('translation_results_provider')}
              </Text>
              <RadioRow
                theme={theme}
                selected={!results.configId}
                label={t('translation_results_provider_same')}
                onPress={() => {
                  if (settings?.activeId) forgetRuntime(settings.activeId); // chosen again: starts afresh
                  changeResults(p => {
                    p.resultsConfigId = null;
                  });
                }}
              />
              {(settings?.configs ?? []).map(config => {
                const preset = findPreset(config.presetId);
                const name = preset ? presetName(preset, t) : config.presetId;
                const cost = costLabel(config);
                return (
                  <RadioRow
                    key={config.id}
                    theme={theme}
                    selected={results.configId === config.id}
                    label={name}
                    detail={cost ? `${config.model} · ${cost}` : config.model}
                    onPress={() => {
                      forgetRuntime(config.id); // chosen again: a stopped queue starts afresh
                      changeResults(p => {
                        p.resultsConfigId = config.id;
                      });
                    }}
                  />
                );
              })}
              {results.configId && settings && !settings.configs.some(c => c.id === results.configId) ? (
                <Text style={[styles.small, { color: theme.warningTextColor ?? theme.primaryColor, marginTop: 6 }]}>
                  {t('translation_results_provider_missing')}
                </Text>
              ) : null}
              <Text style={[styles.small, { color: theme.secondaryTextColor, marginTop: 6 }]}>
                {t('translation_results_provider_note')}
              </Text>
            </>
          ) : null}
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="payments">
            {t('translation_cost_title')}
          </SectionTitle>
          <Text style={[styles.label, local.thresholdLabel, { color: theme.textColor }]}>{t('translation_cost_threshold')}</Text>
          <View style={styles.row}>
            {CURRENCIES.map(currency => (
              <View key={currency} style={[styles.row, local.amount]}>
                <Text style={[local.currency, { color: theme.textColor }]}>
                  {t(currency === 'USD' ? 'translation_cost_usd_label' : 'translation_cost_cny_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    local.amountInput,
                    { backgroundColor: theme.inputBackground, borderColor: theme.borderColor, color: theme.textColor },
                  ]}
                  value={thresholdText[currency]}
                  editable={threshold != null}
                  onChangeText={v => setThresholdText(s => ({ ...s, [currency]: v }))}
                  onBlur={() => commitThreshold(currency)}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={12}
                  accessibilityLabel={`${t('translation_cost_threshold')} ${currency}`}
                />
              </View>
            ))}
          </View>
          <Text style={[styles.small, local.note, { color: theme.secondaryTextColor }]}>
            {t('translation_cost_threshold_note')}
          </Text>
          <Text style={[styles.label, local.thresholdLabel, { color: theme.textColor }]}>{t('translation_budget_label')}</Text>
          <View style={styles.row}>
            {CURRENCIES.map(currency => (
              <View key={currency} style={[styles.row, local.amount]}>
                <Text style={[local.currency, { color: theme.textColor }]}>
                  {t(currency === 'USD' ? 'translation_cost_usd_label' : 'translation_cost_cny_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    local.amountInput,
                    { backgroundColor: theme.inputBackground, borderColor: theme.borderColor, color: theme.textColor },
                  ]}
                  value={budgetText[currency]}
                  editable={budget != null}
                  onChangeText={v => setBudgetText(s => ({ ...s, [currency]: v }))}
                  onBlur={() => commitBudget(currency)}
                  placeholder={t('translation_budget_none')}
                  placeholderTextColor={theme.secondaryTextColor}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={14}
                  accessibilityLabel={`${t('translation_budget_label')} ${currency}`}
                />
              </View>
            ))}
          </View>
          <Text style={[styles.small, local.note, { color: theme.secondaryTextColor }]}>
            {t('translation_budget_note')}
          </Text>
          {costError ? (
            <Message theme={theme} kind="warn">
              {costError}
            </Message>
          ) : null}
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="menu-book">
            {t('glossary_section')}
          </SectionTitle>
          <LinkRow
            theme={theme}
            icon="menu-book"
            label={t('glossary_title')}
            detail={t('glossary_open_detail')}
            onPress={() => navigation.push('GlossaryList')}
          />
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="insights">
            {t('translation_usage_section')}
          </SectionTitle>
          <LinkRow
            theme={theme}
            icon="bar-chart"
            label={t('translation_usage_title')}
            detail={t('translation_usage_open_detail')}
            onPress={() => navigation.push('TranslationUsage')}
          />
          <LinkRow
            theme={theme}
            icon="storage"
            label={t('translation_storage_title')}
            detail={t('translation_storage_open_detail')}
            onPress={() => navigation.push('TranslationStorage')}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  activeCard: { borderWidth: 1 },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  thresholdLabel: { marginTop: 0 },
  amount: { flex: 1, marginRight: 12 },
  currency: { fontSize: 15, marginRight: 8 },
  amountInput: { flex: 1 },
  note: { marginTop: 8 },
  switchText: { flex: 1, marginRight: 12 },
});
