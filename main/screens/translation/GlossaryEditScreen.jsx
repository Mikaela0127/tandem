// One glossary (translation design 11): its name and scope, its entries, sharing in
// the community text format, updating an imported one and deleting it. Without an id
// it creates a glossary first.

import React, { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Share, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppContext } from '../../app';
import { IS_TABLET } from '../../utils/tablet';
import { useStillHere } from '../../utils/useStillHere';
import { useTextScale } from '../../utils/windowSize';
import { switchColors } from '../../utils/tokens';
import { formatGlossaryText } from '../../translation/glossary/textFormat';
import { GlossaryImportError, importErrorKey, updateFromSource } from '../../translation/glossary/importer';
import { Button, Header, Message, RadioRow, SectionTitle, styles } from './common';
import { shareFrom } from '../../utils/shareFrom';
import { glossaryStore } from './glossaryShared';

const SHOWN = 100;
const BLANK = { id: null, source: '', target: '', kind: 'name', caseSensitive: true };

export default function GlossaryEditScreen() {
  const { currentTheme: theme } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const stillHere = useStillHere();
  const params = useRoute().params ?? {};
  const work = params.workId ? { id: String(params.workId), title: params.workTitle, tags: params.tags ?? [] } : null;
  const textScale = useTextScale();
  const [id, setId] = useState(params.id ?? null);

  const [glossary, setGlossary] = useState(null);
  const [form, setForm] = useState({ name: '', scope: work ? 'work' : 'global', scopeKey: work?.tags?.[0] ?? '' });
  const [entries, setEntries] = useState([]);
  const [filter, setFilter] = useState('');
  const [entry, setEntry] = useState(null); // the entry being added or edited
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const shareButton = useRef(null);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    if (id == null) return;
    const n = ++loadId.current;
    try {
      const store = await glossaryStore();
      const [g, list] = await Promise.all([store.getGlossary(id), store.listEntries(id)]);
      if (n !== loadId.current) return;
      if (!g) {
        if (await stillHere()) navigation.goBack();
        return;
      }
      setGlossary(g);
      setForm({ name: g.name, scope: g.scope, scopeKey: g.scope === 'fandom' ? g.scopeKey ?? '' : work?.tags?.[0] ?? '' });
      setEntries(list);
    } catch {
      if (n === loadId.current) setError(t('glossary_load_failed'));
    }
  }, [id, navigation, stillHere, t, work?.tags]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const run = async task => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task(await glossaryStore());
    } catch (e) {
      setError(e instanceof GlossaryImportError ? t(importErrorKey(e)) : t('glossary_save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const scopeKeyOf = () => {
    if (form.scope === 'global') return null;
    if (form.scope === 'work') return glossary?.scope === 'work' ? glossary.scopeKey : work?.id ?? null;
    return form.scopeKey.trim();
  };

  const saveGlossary = () =>
    run(async store => {
      const scopeKey = scopeKeyOf();
      if (form.scope !== 'global' && !scopeKey) {
        setError(t('glossary_fandom_needed'));
        return;
      }
      const patch = { name: form.name.trim() || t('glossary_default_name'), scope: form.scope, scopeKey };
      if (id == null) {
        const newId = await store.createGlossary(patch);
        setId(newId);
      } else {
        await store.updateGlossary(id, patch);
        await load();
      }
      setNotice(t('glossary_saved'));
    });

  const saveEntry = () =>
    run(async store => {
      const e = { source: entry.source, target: entry.target, kind: entry.kind, caseSensitive: entry.caseSensitive };
      if (!e.source.trim() || (e.kind !== 'keep' && !e.target.trim())) {
        setError(t('glossary_entry_incomplete'));
        return;
      }
      if (entry.id == null) await store.addEntry(id, e);
      else await store.updateEntry(entry.id, e);
      setEntry(null);
      await load();
    });

  const deleteEntry = () =>
    run(async store => {
      await store.deleteEntry(entry.id);
      setEntry(null);
      await load();
    });

  const share = async () => {
    const text = formatGlossaryText(
      { version: glossary.version ?? '1.0.0', maintainer: glossary.maintainer, updated: new Date(glossary.updatedAt).toISOString().slice(0, 10) },
      entries,
    );
    try {
      await Share.share({ message: text, title: glossary.name }, shareFrom(shareButton));
    } catch {
      // the reader closed the sheet
    }
  };

  const update = () =>
    run(async store => {
      const r = await updateFromSource(store, glossary);
      setNotice(r.updated ? t('glossary_updated', { version: r.version }) : t('glossary_up_to_date'));
      await load();
    });

  const confirmDelete = () => {
    Alert.alert(t('glossary_delete_title'), t('glossary_delete_message', { name: glossary.name }), [
      { text: t('general_cancel'), style: 'cancel' },
      {
        text: t('general_delete'),
        style: 'destructive',
        onPress: () =>
          run(async store => {
            await store.deleteGlossary(id);
            if (await stillHere()) navigation.goBack();
          }),
      },
    ]);
  };

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? entries.filter(e => e.source.toLowerCase().includes(q) || e.target.toLowerCase().includes(q)) : entries;
    return { list: list.slice(0, SHOWN), more: Math.max(0, list.length - SHOWN) };
  }, [entries, filter]);

  const secondary = { color: theme.secondaryTextColor };
  const inputStyle = [styles.input, { backgroundColor: theme.inputBackground, color: theme.textColor, borderColor: theme.borderColor }];
  const card = [styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }];
  const kindLabel = k => t(`glossary_kind_${k}`);
  // The open work's title only when the glossary is not kept for another work.
  const workDetail =
    glossary?.scope === 'work' && glossary.scopeKey !== work?.id
      ? t('glossary_scope_work_id', { id: glossary.scopeKey ?? '' })
      : work?.title || t('glossary_scope_work_id', { id: work?.id ?? '' });

  // Until the glossary is read, no editor: its empty form would save over the stored
  // name and scope.
  if (id != null && !glossary) {
    return (
      <SafeAreaView key={textScale} style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
        <Header theme={theme} title={t('glossary_title')} onBack={() => navigation.goBack()} />
        {error ? (
          <View style={styles.content}>
            <Message theme={theme} kind="warn">
              {error}
            </Message>
            <Button
              theme={theme}
              kind="secondary"
              icon="refresh"
              title={t('general_retry')}
              onPress={() => {
                setError('');
                load();
              }}
            />
          </View>
        ) : (
          <ActivityIndicator color={theme.primaryColor} style={local.spinner} />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView key={textScale} style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={glossary?.name || t('glossary_new')} onBack={() => navigation.goBack()} />
      <ScrollView automaticallyAdjustKeyboardInsets={IS_TABLET} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {error ? (
          <Message theme={theme} kind="warn">
            {error}
          </Message>
        ) : null}
        {notice ? <Message theme={theme}>{notice}</Message> : null}

        <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
          <Text style={[styles.label, local.first, { color: theme.textColor }]}>{t('glossary_name')}</Text>
          <TextInput
            style={inputStyle}
            value={form.name}
            onChangeText={name => setForm(f => ({ ...f, name }))}
            placeholder={t('glossary_default_name')}
            accessibilityLabel={t('glossary_name')}
            placeholderTextColor={theme.placeholderColor}
          />
          <Text style={[styles.label, { color: theme.textColor }]}>{t('glossary_scope')}</Text>
          <RadioRow
            theme={theme}
            selected={form.scope === 'global'}
            label={t('glossary_scope_global')}
            onPress={() => setForm(f => ({ ...f, scope: 'global' }))}
          />
          <RadioRow
            theme={theme}
            selected={form.scope === 'fandom'}
            label={t('glossary_scope_fandom')}
            detail={t('glossary_scope_fandom_detail')}
            onPress={() => setForm(f => ({ ...f, scope: 'fandom' }))}
          />
          {form.scope === 'fandom' ? (
            <>
              <TextInput
                style={inputStyle}
                value={form.scopeKey}
                onChangeText={scopeKey => setForm(f => ({ ...f, scopeKey }))}
                placeholder={t('glossary_fandom_placeholder')}
                accessibilityLabel={t('glossary_fandom_placeholder')}
                placeholderTextColor={theme.placeholderColor}
                autoCapitalize="none"
              />
              {work?.tags?.length ? (
                <View style={local.chips}>
                  {work.tags.slice(0, 12).map(tag => (
                    <TouchableOpacity
                      key={tag}
                      style={[styles.badge, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }, local.chip]}
                      onPress={() => setForm(f => ({ ...f, scopeKey: tag }))}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.small, { color: theme.textColor }]} numberOfLines={1}>
                        {tag}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
          {work || glossary?.scope === 'work' ? (
            <RadioRow
              theme={theme}
              selected={form.scope === 'work'}
              label={t('glossary_scope_this_work')}
              detail={workDetail}
              onPress={() => setForm(f => ({ ...f, scope: 'work' }))}
            />
          ) : null}
          <Button theme={theme} icon="save" title={t('glossary_save')} onPress={saveGlossary} busy={busy} disabled={busy} />
        </View>

        {id != null ? (
          <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
            <SectionTitle theme={theme} icon="list">
              {t('glossary_entries', { n: entries.length, count: entries.length })}
            </SectionTitle>
            {glossary?.sourceUrl ? (
              <Text style={[styles.small, local.gap, secondary]}>{t('glossary_imported_note')}</Text>
            ) : null}

            {entry ? (
              <View style={card}>
                <Text style={[styles.label, local.first, { color: theme.textColor }]}>{t('glossary_entry_source')}</Text>
                <TextInput
                  style={inputStyle}
                  value={entry.source}
                  onChangeText={source => setEntry(e => ({ ...e, source }))}
                  accessibilityLabel={t('glossary_entry_source')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholderTextColor={theme.placeholderColor}
                />
                {entry.kind !== 'keep' ? (
                  <>
                    <Text style={[styles.label, { color: theme.textColor }]}>{t('glossary_entry_target')}</Text>
                    <TextInput
                      style={inputStyle}
                      value={entry.target}
                      onChangeText={target => setEntry(e => ({ ...e, target }))}
                      accessibilityLabel={t('glossary_entry_target')}
                      placeholderTextColor={theme.placeholderColor}
                    />
                  </>
                ) : null}
                {['name', 'term', 'keep'].map(k => (
                  <RadioRow
                    key={k}
                    theme={theme}
                    selected={entry.kind === k}
                    label={kindLabel(k)}
                    detail={t(`glossary_kind_${k}_detail`)}
                    onPress={() => setEntry(e => ({ ...e, kind: k, caseSensitive: k !== 'term' }))}
                  />
                ))}
                <View style={[styles.row, local.switchRow]}>
                  <Text style={[styles.radioLabel, local.grow, { color: theme.textColor }]}>{t('glossary_case_sensitive')}</Text>
                  <Switch
                    value={entry.caseSensitive}
                    onValueChange={caseSensitive => setEntry(e => ({ ...e, caseSensitive }))}
                    accessibilityLabel={t('glossary_case_sensitive')}
                    {...switchColors(theme)}
                  />
                </View>
                <Button theme={theme} icon="check" title={t('glossary_entry_save')} onPress={saveEntry} busy={busy} disabled={busy} />
                {entry.id != null ? (
                  <Button theme={theme} kind="secondary" icon="delete-outline" title={t('general_delete')} onPress={deleteEntry} disabled={busy} />
                ) : null}
                <Button theme={theme} kind="secondary" title={t('general_cancel')} onPress={() => setEntry(null)} />
              </View>
            ) : (
              <Button theme={theme} kind="secondary" icon="add" title={t('glossary_entry_add')} onPress={() => setEntry({ ...BLANK })} />
            )}

            {entries.length > 8 ? (
              <TextInput
                style={[inputStyle, local.filter]}
                value={filter}
                onChangeText={setFilter}
                placeholder={t('glossary_filter')}
                accessibilityLabel={t('glossary_filter')}
                placeholderTextColor={theme.placeholderColor}
                autoCapitalize="none"
                autoCorrect={false}
              />
            ) : null}
            {shown.list.map(e => (
              <TouchableOpacity
                key={e.id}
                style={[local.entry, { borderBottomColor: theme.borderColor }]}
                onPress={() => setEntry({ ...e })}
                accessibilityRole="button"
                // Without the arrow, which is read out by its name.
                accessibilityLabel={[e.source, e.kind === 'keep' ? null : e.target, kindLabel(e.kind)].filter(Boolean).join(', ')}
              >
                <Text style={[local.entryText, { color: theme.textColor }]} numberOfLines={2}>
                  {e.kind === 'keep' ? e.source : `${e.source} → ${e.target}`}
                </Text>
                <Text style={[styles.small, secondary]}>{kindLabel(e.kind)}</Text>
              </TouchableOpacity>
            ))}
            {shown.more ? (
              <Text style={[styles.small, local.gap, secondary]}>{t('glossary_more', { n: shown.more })}</Text>
            ) : null}
          </View>
        ) : null}

        {glossary ? (
          <View>
            <Button buttonRef={shareButton} theme={theme} kind="secondary" icon="share" title={t('glossary_share')} onPress={share} disabled={!entries.length} />
            {glossary.sourceUrl ? (
              <Button theme={theme} kind="secondary" icon="update" title={t('glossary_check_update')} onPress={update} busy={busy} disabled={busy} />
            ) : null}
            <Button theme={theme} kind="secondary" icon="delete-forever" title={t('glossary_delete')} onPress={confirmDelete} disabled={busy} />
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  spinner: { marginTop: 32 },
  first: { marginTop: 0 },
  grow: { flex: 1 },
  gap: { marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  chip: { borderWidth: 1, maxWidth: '100%' },
  switchRow: { paddingVertical: 10 },
  filter: { marginTop: 12, marginBottom: 4 },
  entry: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  entryText: { fontSize: 15 },
});
