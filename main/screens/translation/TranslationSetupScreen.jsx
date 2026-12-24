// Provider setup (design section 12): what happens, pick a provider, get and paste a
// key, choose a model, test, choose the script, save.
//
// Key handling: the key the reader types lives only in this screen's state until it
// is saved to the keychain (configStore.saveProviderConfig) and is then cleared. It is
// never logged, never put in AsyncStorage, and every error shown is redacted with it.
// The field is not a "password" field to the OS, so iOS does not offer to save the key
// to iCloud Keychain and Android autofill does not store it.

import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, Platform, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AppContext } from '../../app';
import { useKeyCommands } from '../../utils/keyCommands';
import { IS_TABLET } from '../../utils/tablet';
import { useTextScale } from '../../utils/windowSize';
import { switchColors } from '../../utils/tokens';
import { baseDeps } from '../../translation/appDeps';
import { presetName, presetNotice } from '../../translation/presetText';
import { loadTranslationSettings, newConfigId, saveProviderConfig, setTargetLang } from '../../translation/configStore';
import { bindingFor, hasKey, readKey } from '../../translation/keys';
import { onDeviceInfo, onDeviceStatus, prepareOnDevice } from '../../translation/providers/onDevice';
import { checkConfig, effectiveLimits, findPreset } from '../../translation/providers/registry';
import {
  adviceFor,
  customHost,
  defaultConfig,
  formatHeaderLines,
  keyRequired,
  modelFields,
  parseHeaderLines,
  presetSections,
  runConnectionTest,
} from '../../translation/setup';
import { needsGoogleAttribution } from '../../translation/attribution';
import { forgetRuntime } from '../../translation/runtime';
import { Button, Header, Message, RadioRow, SectionTitle, styles } from './common';

const TEST_TIMEOUT_MS = 90_000;

function formFrom(config, preset) {
  return {
    ...modelFields(preset, config.model),
    baseUrl: config.baseUrl ?? '',
    values: { ...(config.values ?? {}) },
    temperature: config.temperature == null ? '' : String(config.temperature),
    concurrency: config.limits?.concurrency != null ? String(config.limits.concurrency) : '',
    rpm: config.limits?.rpm != null ? String(config.limits.rpm) : '',
    batch: config.limits?.batchSegments != null ? String(config.limits.batchSegments) : '',
    instructions: config.instructions ?? '',
    headers: formatHeaderLines(config.extraHeaders),
    allowCellular: config.allowCellular === true,
  };
}

const intOrUndefined = s => (/^\d{1,6}$/.test(s.trim()) ? Number(s.trim()) : undefined);

function buildConfig(id, preset, form) {
  const config = { id, presetId: preset.id, model: form.advModel.trim() || form.model };
  if (form.baseUrl.trim()) config.baseUrl = form.baseUrl.trim();
  const values = {};
  for (const field of preset.fields ?? []) {
    const v = (form.values[field.name] ?? '').trim();
    if (v) values[field.name] = v;
  }
  if (Object.keys(values).length) config.values = values;
  const { headers } = parseHeaderLines(form.headers);
  if (Object.keys(headers).length) config.extraHeaders = headers;
  const temp = form.temperature.trim();
  if (temp && Number.isFinite(Number(temp))) config.temperature = Number(temp);
  const limits = {};
  const c = intOrUndefined(form.concurrency);
  const r = intOrUndefined(form.rpm);
  const b = intOrUndefined(form.batch);
  if (c != null) limits.concurrency = c;
  if (r != null) limits.rpm = r;
  if (b != null) limits.batchSegments = b;
  if (Object.keys(limits).length) config.limits = limits;
  if (form.instructions.trim()) config.instructions = form.instructions.trim();
  if (preset.kind === 'on-device') config.allowCellular = form.allowCellular;
  return config;
}

function formatNumber(n) {
  return Number(n).toLocaleString('en-US');
}

function cardLines(preset, t) {
  const lines = [];
  if (preset.free) {
    const daily = preset.free.perDay != null;
    const amount = daily ? preset.free.perDay : preset.free.perMonth;
    if (amount != null) {
      lines.push(
        t(daily ? 'translation_card_free_day' : 'translation_card_free_month', {
          amount: formatNumber(amount),
          unit: t(`translation_unit_${preset.free.unit}`),
        }),
      );
    }
  }
  const model = preset.models.find(m => m.recommended) ?? preset.models[0];
  const price = model?.price;
  if (price) {
    let line = '';
    if (price.unit === '1M characters' && price.perChar != null) {
      line = t('translation_card_price_chars', { currency: price.currency, price: price.perChar });
    } else if (price.input != null && price.output != null) {
      line = t('translation_card_price_tokens', { currency: price.currency, input: price.input, output: price.output });
    }
    // A free provider's price is what its paid plan or usage beyond the allowance costs.
    if (line) lines.push(preset.group === 'free' ? t('translation_card_paid_beyond', { price: line }) : line);
    if (price.read) lines.push(t('translation_card_read', { date: price.read }));
  }
  return lines;
}

const isFree = preset => preset.kind === 'on-device' || preset.group === 'free' || preset.freeModelsOnly === true;

export default function TranslationSetupScreen({ route }) {
  const { currentTheme: theme } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const editId = route?.params?.configId ?? null;

  const textScale = useTextScale();
  const [step, setStep] = useState(editId ? 'loading' : 'intro');
  const [preset, setPreset] = useState(null);
  const [configId, setConfigId] = useState(null);
  const [form, setForm] = useState(null);
  const [target, setTarget] = useState('zh-Hans');
  const [keyText, setKeyText] = useState('');
  // Whether a key is saved, and for which configuration and endpoint: a check made for
  // an earlier base URL must not count for the one typed since.
  const [keyCheck, setKeyCheck] = useState({ id: null, binding: null, has: false });
  const [originalHadKey, setOriginalHadKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [test, setTest] = useState({ state: 'idle' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [device, setDevice] = useState({ state: 'idle' });
  const [preparing, setPreparing] = useState(false);
  const abortRef = useRef(null);

  // Load settings (and, when editing, the configuration).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const settings = await loadTranslationSettings();
        if (!alive) return;
        setTarget(settings.target);
        if (editId) {
          const config = settings.configs.find(c => c.id === editId);
          const p = config && findPreset(config.presetId);
          if (!config || !p) {
            navigation.goBack();
            return;
          }
          setPreset(p);
          setConfigId(config.id);
          const loaded = formFrom(config, p);
          setForm(loaded);
          setAdvancedOpen(!!(config.baseUrl || config.instructions || config.extraHeaders || loaded.advModel));
          const had = keyRequired(p) || p.group === 'custom' ? await hasKey(config) : false;
          if (!alive) return;
          setOriginalHadKey(had);
          setKeyCheck({ id: config.id, binding: bindingFor(config), has: had });
          setStep('configure');
        }
      } catch {
        if (alive) setSaveError(t('translation_advice_unknown'));
      }
    })();
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [editId, navigation, t]);

  const draft = useMemo(
    () => (preset && form && configId ? buildConfig(configId, preset, form) : null),
    [preset, form, configId],
  );
  const binding = draft ? bindingFor(draft) : null;
  const savedKey = !!binding && keyCheck.has && keyCheck.id === configId && keyCheck.binding === binding;

  // Is a key saved for the endpoint as it is now? (hasKey never deletes anything.)
  useEffect(() => {
    let alive = true;
    if (!draft || !binding) return undefined;
    hasKey(draft).then(
      v => alive && setKeyCheck({ id: configId, binding, has: v }),
      () => alive && setKeyCheck({ id: configId, binding, has: false }),
    );
    return () => {
      alive = false;
    };
    // Only the endpoint matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binding, configId]);

  // On this phone: engine and language status.
  const onDeviceModel = draft?.model;
  useEffect(() => {
    if (!preset || preset.kind !== 'on-device' || !onDeviceModel) return undefined;
    // Leave the status alone while a download runs, so its busy button stays on screen;
    // this effect runs again when the download ends and checks the new status.
    if (preparing) return undefined;
    let alive = true;
    setDevice({ state: 'checking' });
    (async () => {
      const native = baseDeps().onDevice;
      try {
        const info = await onDeviceInfo(native);
        const status =
          info.engine === 'none' ? 'unsupported' : await onDeviceStatus(native, target, onDeviceModel);
        if (alive) setDevice({ state: 'ready', info, status });
      } catch {
        if (alive) setDevice({ state: 'ready', info: { engine: 'none', highFidelity: false }, status: 'unsupported' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [preset, target, onDeviceModel, preparing]);

  // Any change makes a test result stale, and a test still running would report on
  // the old settings: stop it, so its result is never shown.
  const resetTest = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setTest({ state: 'idle' });
  };

  const update = patch => {
    setForm(f => ({ ...f, ...patch }));
    resetTest();
    setSaveError('');
  };

  const choosePreset = p => {
    const id = newConfigId(p.id, Date.now(), Math.random());
    setPreset(p);
    setConfigId(id);
    setForm(formFrom(defaultConfig(p, id), p));
    setKeyText('');
    setOriginalHadKey(false);
    setAdvancedOpen(p.group === 'custom');
    resetTest();
    setSaveError('');
    setStep('configure');
  };

  const onBack = () => {
    resetTest();
    if (step === 'configure' && !editId) setStep('provider');
    else if (step === 'provider') setStep('intro');
    else navigation.goBack();
  };

  useKeyCommands([{ input: '[', command: true, title: t('general_back'), run: onBack }], {
    active: useIsFocused() && step !== 'intro' && !editId,
  });

  // Android's Back goes one step back too.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused() || step === 'intro' || editId) return false;
      onBack();
      return true;
    });
    return () => subscription.remove();
  });

  const openKeyPage = async () => {
    const url = preset?.keyUrl;
    if (!url) return;
    try {
      if (await InAppBrowser.isAvailable()) {
        await InAppBrowser.open(url, {
          showTitle: true,
          toolbarColor: theme.backgroundColor,
          preferredBarTintColor: theme.backgroundColor,
          preferredControlTintColor: theme.primaryColor,
          dismissButtonStyle: 'close',
          enableDefaultShare: false,
        });
      } else {
        await Linking.openURL(url);
      }
    } catch {
      Linking.openURL(url).catch(() => undefined);
    }
  };

  const paste = async () => {
    try {
      const text = await Clipboard.getString();
      if (text) setKeyText(text.trim());
      resetTest();
      setSaveError('');
    } catch {
      // Nothing to paste.
    }
  };

  const runTest = async () => {
    if (!draft) return;
    if (preset.kind !== 'on-device' && keyRequired(preset) && !keyText.trim() && !savedKey) {
      setTest({ state: 'error', advice: { key: 'translation_advice_no_key' } });
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const timer = setTimeout(() => ac.abort(), TEST_TIMEOUT_MS);
    setTest({ state: 'running' });
    const typed = keyText;
    try {
      const result = await runConnectionTest({
        config: draft,
        target,
        signal: ac.signal,
        typedKey: typed,
        // Only read the keychain when a key is saved for this very endpoint.
        readSavedKey: () => (savedKey ? readKey(draft) : Promise.resolve('')),
        deps: baseDeps(),
      });
      if (abortRef.current === ac) setTest({ state: 'ok', result });
    } catch (e) {
      if (abortRef.current === ac) setTest({ state: 'error', advice: adviceFor(e, [typed]) });
    } finally {
      clearTimeout(timer);
    }
  };

  const download = async () => {
    setPreparing(true);
    resetTest();
    try {
      await prepareOnDevice(baseDeps().onDevice, target, draft.model, { allowCellular: form.allowCellular });
    } catch (e) {
      setTest({ state: 'error', advice: adviceFor(e) });
    } finally {
      setPreparing(false);
    }
  };

  const doSave = async config => {
    setSaving(true);
    try {
      // A new configuration becomes the one in use; editing one keeps the current choice.
      await saveProviderConfig(config, { key: keyText, makeActive: !editId });
      forgetRuntime(config.id);
      await setTargetLang(target);
      setKeyText('');
      navigation.goBack();
    } catch (e) {
      const advice = adviceFor(e, [keyText]);
      setSaveError(advice.detail ? `${t('translation_save_failed')} ${advice.detail}` : t('translation_save_failed'));
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    if (!draft) return;
    const problems = checkConfig(draft);
    if (problems.length) {
      setSaveError(t('translation_problems', { problems: problems.join('; ') }));
      return;
    }
    if (keyRequired(preset) && !keyText.trim() && !savedKey) {
      setSaveError(t('translation_need_key'));
      return;
    }
    const host = customHost(preset, draft);
    if (host) {
      Alert.alert(t('translation_host_confirm_title', { host }), t('translation_host_confirm_message'), [
        { text: t('general_cancel'), style: 'cancel' },
        { text: t('translation_save'), onPress: () => doSave(draft) },
      ]);
    } else {
      doSave(draft);
    }
  };

  const input = extra => [
    styles.input,
    { backgroundColor: theme.inputBackground, borderColor: theme.borderColor, color: theme.textColor },
    extra,
  ];

  // ---------------------------------------------------------------------------

  const renderIntro = () => (
    <>
      <Text style={[styles.paragraph, { color: theme.textColor }]}>{t('translation_setup_intro')}</Text>
      <Text style={[styles.paragraph, { color: theme.secondaryTextColor }]}>{t('translation_stance')}</Text>
      <Button theme={theme} title={t('translation_setup_continue')} onPress={() => setStep('provider')} />
    </>
  );

  const renderProviders = () => (
    <>
      <Text style={[styles.small, { color: theme.secondaryTextColor, marginBottom: 16 }]}>
        {t('translation_setup_terms')}
      </Text>
      {presetSections().map(section => (
        <View key={section.id} style={{ marginBottom: 12 }}>
          <SectionTitle theme={theme}>{t(`translation_section_${section.id}`)}</SectionTitle>
          {section.presets.map(p => (
            <TouchableOpacity
              key={p.id}
              style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}
              onPress={() => choosePreset(p)}
              accessibilityRole="button"
            >
              <View style={styles.row}>
                <Text style={{ color: theme.textColor, fontSize: 16, fontWeight: '600', flex: 1 }}>{presetName(p, t)}</Text>
                <Icon name="chevron-right" size={22} color={theme.iconColor} />
              </View>
              <View style={[styles.row, { flexWrap: 'wrap' }]}>
                {isFree(p) ? (
                  <View style={[styles.badge, { backgroundColor: theme.tagBackground }]}>
                    <Text style={{ color: theme.tagTextColor, fontSize: 12 }}>{t('translation_badge_free')}</Text>
                  </View>
                ) : null}
                {p.filtersExplicit ? (
                  <View style={[styles.badge, { backgroundColor: theme.warningBackground }]}>
                    <Text style={{ color: theme.warningTextColor, fontSize: 12 }}>{t('translation_badge_filters')}</Text>
                  </View>
                ) : null}
              </View>
              {cardLines(p, t).map(line => (
                <Text key={line} style={[styles.small, { color: theme.secondaryTextColor, marginTop: 4 }]}>
                  {line}
                </Text>
              ))}
            </TouchableOpacity>
          ))}
        </View>
      ))}
    </>
  );

  const renderNotices = () =>
    preset.notices.length ? (
      <View style={{ marginBottom: 8 }}>
        {preset.notices.map(n => (
          <Text key={n} style={[styles.small, { color: theme.secondaryTextColor, marginBottom: 6 }]}>
            • {presetNotice(n, t)}
          </Text>
        ))}
      </View>
    ) : null;

  const renderModels = () => {
    const models = preset.models.filter(m => m.id !== 'high-fidelity' || device.info?.highFidelity);
    if (!models.length) return null;
    return (
      <View style={{ marginTop: 8 }}>
        <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_model')}</Text>
        {models.map(m => (
          <RadioRow
            key={m.id}
            theme={theme}
            selected={!form.advModel.trim() && form.model === m.id}
            label={preset.kind === 'on-device' ? t(`translation_model_${m.id}`) : m.id}
            detail={m.recommended ? t('translation_model_recommended') : undefined}
            onPress={() => update({ model: m.id, advModel: '' })}
          />
        ))}
      </View>
    );
  };

  const renderOnDevice = () => {
    const status = device.state === 'ready' ? device.status : 'checking';
    return (
      <>
        <Message theme={theme} kind={status === 'unsupported' ? 'warn' : 'info'}>
          {t(`translation_on_device_status_${status}`)}
        </Message>
        {status === 'downloadable' ? (
          <>
            {Platform.OS === 'android' ? (
              <View style={[styles.row, { justifyContent: 'space-between', marginVertical: 6 }]}>
                <Text style={{ color: theme.textColor, fontSize: 15, flex: 1 }}>{t('translation_on_device_cellular')}</Text>
                <Switch
                  value={form.allowCellular}
                  onValueChange={v => update({ allowCellular: v })}
                  accessibilityLabel={t('translation_on_device_cellular')}
                  {...switchColors(theme)}
                />
              </View>
            ) : null}
            <Button
              theme={theme}
              icon="file-download"
              title={preparing ? t('translation_on_device_downloading') : t('translation_on_device_download')}
              busy={preparing}
              onPress={download}
            />
          </>
        ) : null}
        {renderModels()}
      </>
    );
  };

  const renderAccount = () => {
    const required = keyRequired(preset);
    const host = customHost(preset, draft);
    const { badLines } = parseHeaderLines(form.headers);
    const limits = effectiveLimits(preset, {});
    return (
      <>
        {preset.keyUrl ? (
          <>
            <Button
              theme={theme}
              kind="secondary"
              icon="open-in-new"
              title={t('translation_key_get')}
              onPress={openKeyPage}
              accessibilityRole="link"
            />
            <Text style={[styles.small, { color: theme.secondaryTextColor, marginVertical: 6 }]}>
              {t('translation_key_steps')}
            </Text>
          </>
        ) : null}

        {(preset.fields ?? []).map(field => (
          <View key={field.name}>
            <Text style={[styles.label, { color: theme.textColor }]}>{field.label}</Text>
            <TextInput
              style={input()}
              value={form.values[field.name] ?? ''}
              onChangeText={v => update({ values: { ...form.values, [field.name]: v } })}
              accessibilityLabel={field.label}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
            />
          </View>
        ))}

        <Text style={[styles.label, { color: theme.textColor }]}>
          {required ? t('translation_key_label') : t('translation_key_label_optional')}
        </Text>
        <View style={styles.row}>
          <TextInput
            style={input({ flex: 1 })}
            value={keyText}
            onChangeText={v => {
              setKeyText(v);
              resetTest();
              setSaveError('');
            }}
            placeholder={savedKey ? t('translation_key_placeholder_saved') : t('translation_key_placeholder')}
            placeholderTextColor={theme.placeholderColor}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            textContentType="none"
            importantForAutofill="no"
            accessibilityLabel={t('translation_key_label')}
          />
          <TouchableOpacity onPress={paste} style={{ marginLeft: 8, padding: 8 }} accessibilityRole="button">
            <Text style={{ color: theme.primaryColor, fontSize: 15, fontWeight: '600' }}>{t('translation_key_paste')}</Text>
          </TouchableOpacity>
        </View>
        {originalHadKey && !savedKey && !keyText.trim() ? (
          <Message theme={theme} kind="warn">
            {t('translation_key_endpoint_changed')}
          </Message>
        ) : null}

        {renderModels()}

        <TouchableOpacity
          style={[styles.row, { marginTop: 16 }]}
          onPress={() => setAdvancedOpen(o => !o)}
          accessibilityRole="button"
          accessibilityLabel={t('translation_advanced')}
          accessibilityValue={{ text: t(advancedOpen ? 'general_expanded' : 'general_collapsed') }}
        >
          <Icon name={advancedOpen ? 'expand-less' : 'expand-more'} size={22} color={theme.iconColor} />
          <Text style={{ color: theme.textColor, fontSize: 16, marginLeft: 6 }}>{t('translation_advanced')}</Text>
        </TouchableOpacity>
        {advancedOpen ? (
          <View>
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_base_url')}</Text>
            <TextInput
              style={input()}
              value={form.baseUrl}
              placeholder={preset.baseUrl}
              placeholderTextColor={theme.placeholderColor}
              onChangeText={v => update({ baseUrl: v })}
              accessibilityLabel={t('translation_adv_base_url')}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_model_id')}</Text>
            <TextInput
              style={input()}
              value={form.advModel || (preset.models.length ? '' : form.model)}
              onChangeText={v => update(preset.models.length ? { advModel: v } : { model: v.trim(), advModel: '' })}
              accessibilityLabel={t('translation_adv_model_id')}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {preset.kind !== 'anthropic' ? (
              <>
                <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_temperature')}</Text>
                <TextInput
                  style={input()}
                  value={form.temperature}
                  onChangeText={v => update({ temperature: v })}
                  accessibilityLabel={t('translation_adv_temperature')}
                  keyboardType="decimal-pad"
                />
              </>
            ) : null}
            <Text style={[styles.label, { color: theme.textColor }]}>
              {t('translation_adv_concurrency', { max: limits.concurrency })}
            </Text>
            <TextInput
              style={input()}
              value={form.concurrency}
              onChangeText={v => update({ concurrency: v })}
              accessibilityLabel={t('translation_adv_concurrency', { max: limits.concurrency })}
              keyboardType="number-pad"
            />
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_rpm', { max: limits.rpm })}</Text>
            <TextInput
              style={input()}
              value={form.rpm}
              onChangeText={v => update({ rpm: v })}
              accessibilityLabel={t('translation_adv_rpm', { max: limits.rpm })}
              keyboardType="number-pad"
            />
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_batch')}</Text>
            <TextInput
              style={input()}
              value={form.batch}
              placeholder={String(limits.batchSegments)}
              placeholderTextColor={theme.placeholderColor}
              onChangeText={v => update({ batch: v })}
              accessibilityLabel={t('translation_adv_batch')}
              keyboardType="number-pad"
            />
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_instructions')}</Text>
            <TextInput
              style={input({ minHeight: 70, textAlignVertical: 'top' })}
              value={form.instructions}
              onChangeText={v => update({ instructions: v })}
              accessibilityLabel={t('translation_adv_instructions')}
              multiline
            />
            <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_adv_headers')}</Text>
            <TextInput
              style={input({ minHeight: 60, textAlignVertical: 'top' })}
              value={form.headers}
              onChangeText={v => update({ headers: v })}
              accessibilityLabel={t('translation_adv_headers')}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
            />
            {badLines.length ? (
              <Text style={[styles.small, { color: theme.warningTextColor, marginTop: 4 }]}>
                {t('translation_adv_headers_bad', { lines: badLines.join(', ') })}
              </Text>
            ) : null}
          </View>
        ) : null}

        {host ? (
          <Message theme={theme} kind="warn">
            {t('translation_host_notice', { host })}
          </Message>
        ) : null}
      </>
    );
  };

  const renderTestResult = () => {
    if (test.state === 'ok') {
      const u = test.result.usage;
      return (
        <Message theme={theme}>
          {t('translation_test_ok', { ms: test.result.ms })}
          {'\n\n'}
          {test.result.sample}
          {/* ML Kit's output is shown here too (attribution.ts). */}
          {needsGoogleAttribution(preset?.kind, Platform.OS) ? `\n${t('translation_attribution_google')}` : ''}
          {u && (u.inputTokens != null || u.outputTokens != null)
            ? `\n\n${t('translation_test_tokens', { input: u.inputTokens ?? 0, output: u.outputTokens ?? 0 })}`
            : ''}
        </Message>
      );
    }
    if (test.state === 'error') {
      return (
        <Message theme={theme} kind="warn">
          {t(test.advice.key)}
          {test.advice.detail ? `\n\n${t('translation_advice_detail', { detail: test.advice.detail })}` : ''}
        </Message>
      );
    }
    return null;
  };

  const renderConfigure = () => (
    <>
      <SectionTitle theme={theme} icon="translate">
        {presetName(preset, t)}
      </SectionTitle>
      {renderNotices()}
      {preset.kind === 'on-device' ? renderOnDevice() : renderAccount()}

      <View style={{ marginTop: 16 }}>
        <Text style={[styles.label, { color: theme.textColor }]}>{t('translation_settings_target')}</Text>
        {['zh-Hans', 'zh-Hant'].map(code => (
          <RadioRow
            key={code}
            theme={theme}
            selected={target === code}
            label={t(code === 'zh-Hans' ? 'translation_target_hans' : 'translation_target_hant')}
            onPress={() => {
              setTarget(code);
              resetTest();
            }}
          />
        ))}
      </View>

      <View style={{ marginTop: 16 }}>
        <Button
          theme={theme}
          kind="secondary"
          icon="network-check"
          title={test.state === 'running' ? t('translation_test_running') : t('translation_test')}
          busy={test.state === 'running'}
          disabled={preset.kind === 'on-device' && device.status !== 'installed'}
          onPress={runTest}
        />
        {renderTestResult()}
        {saveError ? <Message theme={theme} kind="warn">{saveError}</Message> : null}
        <Button
          theme={theme}
          title={saving ? t('translation_saving') : t('translation_save')}
          busy={saving}
          disabled={preset.kind === 'on-device' && device.status === 'unsupported'}
          onPress={onSave}
        />
      </View>
    </>
  );

  return (
    <SafeAreaView key={textScale} style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header
        theme={theme}
        title={step === 'provider' ? t('translation_setup_choose') : t('translation_setup_title')}
        onBack={onBack}
      />
      <ScrollView automaticallyAdjustKeyboardInsets={IS_TABLET} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {step === 'intro' ? renderIntro() : null}
        {step === 'provider' ? renderProviders() : null}
        {step === 'configure' && preset && form ? renderConfigure() : null}
        {step === 'loading' && saveError ? <Message theme={theme} kind="warn">{saveError}</Message> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
