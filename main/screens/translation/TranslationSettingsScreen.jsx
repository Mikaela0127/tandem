// Settings > Translation: saved providers, the one in use, and the target script
// (design section 12). Keys are never read here, only whether one is saved.

import React, { useCallback, useContext, useState } from 'react';
import { Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppContext } from '../../app';
import { deleteProviderConfig, loadTranslationSettings, setActiveConfig, setTargetLang } from '../../translation/configStore';
import { hasKey } from '../../translation/keys';
import { findPreset } from '../../translation/providers/registry';
import { keyRequired } from '../../translation/setup';
import { Button, Header, Message, RadioRow, SectionTitle, styles } from './common';

export default function TranslationSettingsScreen() {
  const { currentTheme: theme } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [settings, setSettings] = useState(null);
  const [keyState, setKeyState] = useState({});
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const s = await loadTranslationSettings();
      const states = {};
      for (const c of s.configs) {
        const preset = findPreset(c.presetId);
        states[c.id] = !preset || !keyRequired(preset) ? 'none' : (await hasKey(c)) ? 'saved' : 'missing';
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
    }, [reload]),
  );

  const run = async fn => {
    try {
      await fn();
    } catch {
      setError(t('translation_save_failed'));
    }
    reload();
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
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={t('translation_settings_title')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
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
            const name = preset ? preset.name : config.presetId;
            const active = settings.activeId === config.id;
            return (
              <View
                key={config.id}
                style={[
                  styles.card,
                  { backgroundColor: theme.cardBackground, borderColor: active ? theme.primaryColor : theme.borderColor },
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
                    <TouchableOpacity style={{ marginRight: 20 }} onPress={() => run(() => setActiveConfig(config.id))}>
                      <Text style={{ color: theme.primaryColor, fontSize: 15 }}>{t('translation_settings_use')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={{ marginRight: 20 }}
                    onPress={() => navigation.push('TranslationSetup', { configId: config.id })}
                  >
                    <Text style={{ color: theme.primaryColor, fontSize: 15 }}>{t('translation_settings_edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => confirmRemove(config, name)}>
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
      </ScrollView>
    </SafeAreaView>
  );
}
