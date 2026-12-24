// Settings > Translation > Glossaries (translation design 11): the reader's glossaries
// with their scope, size and how often translations used their names, plus import
// from a link, a file or the ao3-chinese community index. Opened from the reader, it
// gets the work's id, title and tags so a new glossary can be scoped to them.

import React, { useCallback, useContext, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import RNFS from 'react-native-fs';
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import { AppContext } from '../../app';
import { IS_TABLET } from '../../utils/tablet';
import { switchColors } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import {
  fetchGlossaryText,
  fetchIndex,
  GlossaryImportError,
  importErrorKey,
  nameFromUrl,
  parseOrThrow,
  suggestFandom,
} from '../../translation/glossary/importer';
import { Button, Header, Message, RadioRow, SectionTitle, styles } from './common';
import { adherence, glossaryStore, scopeLabel } from './glossaryShared';

function importErrorText(t, e) {
  return e instanceof GlossaryImportError ? t(importErrorKey(e)) : t('translation_advice_unknown');
}

export default function GlossaryListScreen() {
  const textScale = useTextScale();
  const { currentTheme: theme } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const params = useRoute().params ?? {};
  const work = params.workId ? { id: String(params.workId), title: params.workTitle, tags: params.tags ?? [] } : null;

  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState(null); // community index, once asked for
  const [pending, setPending] = useState(null); // a parsed file waiting to be saved
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    try {
      const store = await glossaryStore();
      const [glossaries, counts, stats] = await Promise.all([store.listGlossaries(), store.entryCounts(), store.stats()]);
      if (id !== loadId.current) return;
      setList(glossaries.map(g => ({ ...g, count: counts.get(g.id) ?? 0, used: adherence(stats.get(g.id)) })));
      setError('');
    } catch {
      if (id !== loadId.current) return;
      setList([]);
      setError(t('glossary_load_failed'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // The error is shown after the reload, which would otherwise clear it.
  const toggle = async (g, enabled) => {
    setList(cur => cur?.map(x => (x.id === g.id ? { ...x, enabled } : x)));
    let failed = false;
    try {
      await (await glossaryStore()).updateGlossary(g.id, { enabled });
    } catch {
      failed = true;
    }
    await load();
    if (failed) setError(t('glossary_save_failed'));
  };

  const stage = (text, source) => {
    const parsed = parseOrThrow(text);
    const names = [source.name, ...(source.tags ?? [])].filter(Boolean);
    const fandom = work ? suggestFandom(names, work.tags) : null;
    setPending({
      ...parsed,
      name: source.name || t('glossary_default_name'),
      url: source.url ?? null,
      feedback: source.feedback ?? null,
      maintainer: parsed.maintainer ?? source.maintainer ?? null,
      scope: fandom ? 'fandom' : 'global',
      scopeKey: fandom ?? (work?.tags?.[0] || ''),
    });
  };

  const run = async task => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(importErrorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const fromLink = (url, source = {}) =>
    run(async () => {
      const text = await fetchGlossaryText(url);
      stage(text, { name: source.name ?? nameFromUrl(url), url, ...source });
    });

  const fromFile = () =>
    run(async () => {
      let file;
      try {
        [file] = await pick({ type: [types.plainText] });
      } catch (e) {
        if (isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED) return;
        throw e;
      }
      if (!file?.uri) return;
      const [copy] = await keepLocalCopy({
        destination: 'cachesDirectory',
        files: [{ uri: file.uri, fileName: file.name ?? 'glossary.txt' }],
      });
      if (copy.status !== 'success') throw new GlossaryImportError('network', 'Could not read the file');
      const path = decodeURIComponent(copy.localUri.replace(/^file:\/\//, ''));
      let text;
      try {
        const stat = await RNFS.stat(path);
        if (Number(stat.size) > 2 * 1024 * 1024) throw new GlossaryImportError('too-large', 'too large');
        text = await RNFS.readFile(path, 'utf8');
      } finally {
        // the copy goes whether or not it could be read
        RNFS.unlink(path).catch(() => {});
      }
      stage(text, { name: (file.name ?? '').replace(/\.txt$/i, '') });
    });

  const browse = () =>
    run(async () => {
      setIndex(await fetchIndex());
    });

  // Nothing on the device may open the address; the tap then does nothing.
  const openFeedback = url => Linking.openURL(url).catch(() => {});

  const save = () =>
    run(async () => {
      const p = pending;
      const scopeKey = p.scope === 'global' ? null : p.scope === 'work' ? work?.id : p.scopeKey.trim();
      if (p.scope === 'fandom' && !scopeKey) {
        setError(t('glossary_fandom_needed'));
        return;
      }
      const store = await glossaryStore();
      await store.createGlossary(
        {
          name: p.name.trim() || t('glossary_default_name'),
          scope: p.scope,
          scopeKey,
          sourceUrl: p.url,
          version: p.version,
          maintainer: p.maintainer,
        },
        p.entries,
      );
      setPending(null);
      await load();
    });

  const secondary = { color: theme.secondaryTextColor };
  const inputStyle = [styles.input, { backgroundColor: theme.inputBackground, color: theme.textColor, borderColor: theme.borderColor }];
  const card = [styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }];

  return (
    <SafeAreaView key={textScale} style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={t('glossary_title')} onBack={() => navigation.goBack()} />
      <ScrollView automaticallyAdjustKeyboardInsets={IS_TABLET} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.paragraph, secondary]}>{t('glossary_note')}</Text>
        {error ? (
          <Message theme={theme} kind="warn">
            {error}
          </Message>
        ) : null}

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="menu-book">
            {t('glossary_yours')}
          </SectionTitle>
          {list == null ? <ActivityIndicator color={theme.primaryColor} /> : null}
          {list && list.length === 0 ? <Message theme={theme}>{t('glossary_empty')}</Message> : null}
          {(list ?? []).map(g => (
            <TouchableOpacity
              key={g.id}
              style={card}
              onPress={() => navigation.push('GlossaryEdit', { id: g.id, ...params })}
              accessibilityRole="button"
              accessibilityLabel={[
                g.name,
                scopeLabel(t, g, work && g.scopeKey === work.id ? work.title : null),
                t('glossary_entries', { n: g.count, count: g.count }),
                g.maintainer && t('glossary_shared_by', { maintainer: g.maintainer, version: g.version ?? '?' }),
                g.used != null && t('glossary_names_used', { percent: g.used }),
                t(g.enabled ? 'translation_settings_active' : 'glossary_not_in_use'),
              ]
                .filter(Boolean)
                .join(', ')}
              accessibilityActions={[{ name: 'toggle', label: t(g.enabled ? 'glossary_disable' : 'glossary_enabled') }]}
              onAccessibilityAction={event => {
                if (event.nativeEvent.actionName === 'toggle') toggle(g, !g.enabled);
              }}
            >
              <View style={styles.row}>
                <View style={local.grow}>
                  <Text style={[local.title, { color: theme.textColor }]} numberOfLines={2}>
                    {g.name}
                  </Text>
                  <Text style={[styles.small, secondary]}>
                    {scopeLabel(t, g, work && g.scopeKey === work.id ? work.title : null)} ·{' '}
                    {t('glossary_entries', { n: g.count, count: g.count })}
                  </Text>
                  {g.maintainer ? (
                    <Text style={[styles.small, secondary]}>
                      {t('glossary_shared_by', { maintainer: g.maintainer, version: g.version ?? '?' })}
                    </Text>
                  ) : null}
                  {g.used != null ? (
                    <Text style={[styles.small, secondary]}>{t('glossary_names_used', { percent: g.used })}</Text>
                  ) : null}
                </View>
                <Switch
                  value={g.enabled}
                  onValueChange={v => toggle(g, v)}
                  accessibilityLabel={`${t('glossary_enabled')}, ${g.name}`}
                  {...switchColors(theme)}
                />
              </View>
            </TouchableOpacity>
          ))}
          <Button
            theme={theme}
            kind="secondary"
            icon="add"
            title={t('glossary_new')}
            onPress={() => navigation.push('GlossaryEdit', params)}
          />
        </View>

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <SectionTitle theme={theme} icon="download">
            {t('glossary_import')}
          </SectionTitle>
          <Text style={[styles.small, local.gap, secondary]}>{t('glossary_import_note')}</Text>

          {pending ? (
            <View style={card}>
              <Text style={[styles.label, local.first, { color: theme.textColor }]}>{t('glossary_name')}</Text>
              <TextInput
                style={inputStyle}
                value={pending.name}
                onChangeText={name => setPending(p => ({ ...p, name }))}
                accessibilityLabel={t('glossary_name')}
                placeholderTextColor={theme.placeholderColor}
              />
              <Text style={[styles.small, local.gap, secondary]}>
                {t('glossary_import_summary', { n: pending.entries.length, version: pending.version })}
                {pending.maintainer ? ` ${t('glossary_shared_by_short', { maintainer: pending.maintainer })}` : ''}
              </Text>
              {pending.skippedRegex ? (
                <Text style={[styles.small, secondary]}>{t('glossary_import_regex', { n: pending.skippedRegex })}</Text>
              ) : null}
              {pending.skippedLines ? (
                <Text style={[styles.small, secondary]}>{t('glossary_import_skipped', { n: pending.skippedLines })}</Text>
              ) : null}
              <Text style={[styles.label, { color: theme.textColor }]}>{t('glossary_scope')}</Text>
              <RadioRow
                theme={theme}
                selected={pending.scope === 'global'}
                label={t('glossary_scope_global')}
                onPress={() => setPending(p => ({ ...p, scope: 'global' }))}
              />
              <RadioRow
                theme={theme}
                selected={pending.scope === 'fandom'}
                label={t('glossary_scope_fandom')}
                detail={t('glossary_scope_fandom_detail')}
                onPress={() => setPending(p => ({ ...p, scope: 'fandom' }))}
              />
              {pending.scope === 'fandom' ? (
                <TextInput
                  style={inputStyle}
                  value={pending.scopeKey}
                  onChangeText={scopeKey => setPending(p => ({ ...p, scopeKey }))}
                  placeholder={t('glossary_fandom_placeholder')}
                  accessibilityLabel={t('glossary_fandom_placeholder')}
                  placeholderTextColor={theme.placeholderColor}
                  autoCapitalize="none"
                />
              ) : null}
              {work ? (
                <RadioRow
                  theme={theme}
                  selected={pending.scope === 'work'}
                  label={t('glossary_scope_this_work')}
                  detail={work.title}
                  onPress={() => setPending(p => ({ ...p, scope: 'work' }))}
                />
              ) : null}
              <Button theme={theme} icon="save" title={t('glossary_import_save')} onPress={save} busy={busy} disabled={busy} />
              <Button theme={theme} kind="secondary" title={t('general_cancel')} onPress={() => setPending(null)} />
            </View>
          ) : (
            <>
              <Text style={[styles.label, { color: theme.textColor }]}>{t('glossary_import_link')}</Text>
              <View style={styles.row}>
                <TextInput
                  style={[inputStyle, local.grow]}
                  value={link}
                  onChangeText={setLink}
                  placeholder="https://raw.githubusercontent.com/…"
                  accessibilityLabel={t('glossary_import_link')}
                  placeholderTextColor={theme.placeholderColor}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <TouchableOpacity
                  style={local.go}
                  onPress={() => fromLink(link.trim())}
                  disabled={busy || !link.trim()}
                  accessibilityRole="button"
                  accessibilityLabel={t('glossary_import_get')}
                >
                  <Icon name="arrow-forward" size={24} color={theme.primaryColor} />
                </TouchableOpacity>
              </View>
              <Button theme={theme} kind="secondary" icon="description" title={t('glossary_import_file')} onPress={fromFile} disabled={busy} />
              <Button theme={theme} kind="secondary" icon="public" title={t('glossary_import_browse')} onPress={browse} disabled={busy} busy={busy && !index} />
            </>
          )}

          {index && !pending ? (
            <View>
              <Text style={[styles.small, local.gap, secondary]}>{t('glossary_community_note')}</Text>
              {index.map(item => (
                <View key={item.url} style={card}>
                  <TouchableOpacity onPress={() => fromLink(item.url, item)} disabled={busy} accessibilityRole="button">
                    <Text style={[local.title, { color: theme.textColor }]}>{item.name}</Text>
                    <Text style={[styles.small, secondary]}>
                      {[item.tags.join(' / '), item.maintainer].filter(Boolean).join(' · ')}
                    </Text>
                  </TouchableOpacity>
                  {item.feedback ? (
                    <TouchableOpacity
                      onPress={() => openFeedback(item.feedback)}
                      accessibilityRole="link"
                      accessibilityLabel={`${t('glossary_feedback')}, ${item.name}`}
                    >
                      <Text style={[styles.small, local.link, { color: theme.primaryColor }]}>{t('glossary_feedback')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  grow: { flex: 1 },
  title: { fontSize: 16, fontWeight: '600', marginBottom: 2 },
  gap: { marginBottom: 8 },
  first: { marginTop: 0 },
  go: { paddingHorizontal: 12, paddingVertical: 8 },
  link: { marginTop: 6 },
});
