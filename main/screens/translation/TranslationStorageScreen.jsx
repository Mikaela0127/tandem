// Settings > Translation > Stored translations (design 9, "Size"): the size of
// translations.db's translations, per work, largest first, with delete, and of its AO3
// tag translations (design 11.1), which "Delete all" removes too. Usage records are
// kept. Titles come from CO3's library; a work not in it shows its id.

import React, { useCallback, useContext, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AppContext } from '../../app';
import { deleteAllTranslations, deleteWork, resultStorage, storageByWork, tagStorage } from '../../translation/cache';
import { translationCache } from '../../translation/cacheDb';
import { formatBytes } from '../../translation/usage';
import { listJobs } from '../../translation/wholeWork/jobStore';
import { Button, Header, Message, SectionTitle, styles } from './common';
import { countDeclinedTags, forgetTagTranslations } from './tagTranslation';
import { forgetResultTranslations } from './resultTranslation';
import { wholeWorkJobs } from './wholeWorkJobs';

const NO_TAGS = { tags: 0, bytes: 0 };
const NO_RESULTS = { texts: 0, bytes: 0 };
const TARGETS = ['zh-Hans', 'zh-Hant'];

async function libraryTitle(workDAO, workId) {
  if (!workDAO) return null;
  try {
    const work = await workDAO.get(workId);
    const title = work && typeof work.title === 'string' ? work.title.trim() : '';
    return title || null;
  } catch {
    return null;
  }
}

export default function TranslationStorageScreen() {
  const { currentTheme: theme, workDAO } = useContext(AppContext);
  const { t } = useTranslation();
  const navigation = useNavigation();
  const [works, setWorks] = useState(null); // null while loading
  const [tags, setTags] = useState(NO_TAGS); // stored AO3 tag translations
  const [results, setResults] = useState(NO_RESULTS); // stored titles and summaries of listed works
  const [declined, setDeclined] = useState(0); // tags a provider declined: kept too, though not translated
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    try {
      const db = await translationCache();
      const rows = await storageByWork(db);
      const tagRows = await tagStorage(db);
      const resultRows = await resultStorage(db);
      const declinedTags = await countDeclinedTags();
      const out = [];
      for (const row of rows) out.push({ ...row, title: await libraryTitle(workDAO, row.workId) });
      if (id !== loadId.current) return;
      setWorks(out);
      setTags(tagRows);
      setResults(resultRows);
      setDeclined(declinedTags);
      setError('');
    } catch {
      if (id !== loadId.current) return;
      setWorks([]);
      setTags(NO_TAGS);
      setResults(NO_RESULTS);
      setDeclined(0);
      setError(t('translation_advice_unknown'));
    }
  }, [t, workDAO]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const remove = async action => {
    setBusy(true);
    let failed = false;
    try {
      await action(await translationCache());
    } catch {
      failed = true;
    }
    await load();
    setBusy(false);
    if (failed) setError(t('translation_storage_delete_failed'));
  };

  const labelOf = work => work.title ?? t('translation_storage_work_fallback', { id: work.workId });

  const confirmDelete = work => {
    Alert.alert(t('translation_storage_delete_title'), t('translation_storage_delete_message', { title: labelOf(work) }), [
      { text: t('general_cancel'), style: 'cancel' },
      {
        text: t('general_delete'),
        style: 'destructive',
        onPress: () =>
          remove(async db => {
            // Whole-work jobs go first, and a running one is stopped: it would write its
            // later chapters back and end as done with the earlier ones deleted.
            for (const target of TARGETS) await wholeWorkJobs.cancel(work.workId, target);
            await deleteWork(db, work.workId);
          }),
      },
    ]);
  };

  const confirmDeleteAll = () => {
    Alert.alert(t('translation_storage_delete_all_title'), t('translation_storage_delete_all_message'), [
      { text: t('general_cancel'), style: 'cancel' },
      {
        text: t('general_delete'),
        style: 'destructive',
        onPress: () =>
          remove(async db => {
            // As for one work: no job may go on writing, or show done, after this.
            for (const job of await listJobs(db)) await wholeWorkJobs.cancel(job.workId, job.target);
            await deleteAllTranslations(db);
            forgetResultTranslations();
            await forgetTagTranslations();
          }),
      },
    ]);
  };

  const list = works ?? [];
  const stored = list.length > 0 || tags.tags > 0 || results.texts > 0;
  const totalBytes = list.reduce((sum, w) => sum + w.bytes, 0) + tags.bytes + results.bytes;
  const totalSegments = list.reduce((sum, w) => sum + w.segments, 0);
  const secondary = { color: theme.secondaryTextColor };
  const danger = { color: theme.warningTextColor ?? theme.primaryColor };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.backgroundColor }]} edges={['top', 'left', 'right']}>
      <Header theme={theme} title={t('translation_storage_title')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.paragraph, secondary]}>{t('translation_storage_note')}</Text>
        {error ? (
          <Message theme={theme} kind="warn">
            {error}
          </Message>
        ) : null}
        {works == null ? <ActivityIndicator color={theme.primaryColor} style={local.spinner} /> : null}
        {works && !stored && !error ? <Message theme={theme}>{t('translation_storage_empty')}</Message> : null}

        {stored || declined > 0 ? (
          <View style={[styles.section, { borderBottomColor: theme.borderColor }]}>
            {stored ? (
              <SectionTitle theme={theme} icon="storage">
                {t('translation_storage_total', { size: formatBytes(totalBytes) })}
              </SectionTitle>
            ) : null}
            {list.length ? (
              <Text style={[styles.small, local.summary, secondary]}>
                {t('translation_storage_paragraphs', { paragraphs: totalSegments })}
              </Text>
            ) : null}
            {tags.tags > 0 ? (
              <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
                <View style={local.workText}>
                  <Text style={[local.title, { color: theme.textColor }]}>{t('translation_storage_tags')}</Text>
                  <Text style={[styles.small, local.detail, secondary]}>
                    {formatBytes(tags.bytes)} · {t('translation_storage_tag_count', { tags: tags.tags })}
                  </Text>
                </View>
              </View>
            ) : null}
            {results.texts > 0 ? (
              <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
                <View style={local.workText}>
                  <Text style={[local.title, { color: theme.textColor }]}>{t('translation_storage_results')}</Text>
                  <Text style={[styles.small, local.detail, secondary]}>
                    {formatBytes(results.bytes)} · {t('translation_storage_result_count', { texts: results.texts })}
                  </Text>
                </View>
              </View>
            ) : null}
            {declined > 0 ? (
              <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
                <View style={local.workText}>
                  <Text style={[local.title, { color: theme.textColor }]}>{t('translation_reader_declined')}</Text>
                  <Text style={[styles.small, local.detail, secondary]}>
                    {t('translation_storage_tag_count', { tags: declined })}
                  </Text>
                </View>
              </View>
            ) : null}
            {list.map(work => (
              <View
                key={String(work.workId)}
                style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}
              >
                <View style={styles.row}>
                  <View style={local.workText}>
                    <Text style={[local.title, { color: theme.textColor }]} numberOfLines={2}>
                      {labelOf(work)}
                    </Text>
                    <Text style={[styles.small, local.detail, secondary]}>
                      {formatBytes(work.bytes)} · {t('translation_storage_paragraphs', { paragraphs: work.segments })}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={local.delete}
                    onPress={() => confirmDelete(work)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('general_delete')} ${labelOf(work)}`}
                  >
                    <Icon name="delete-outline" size={20} color={danger.color} />
                    <Text style={[local.deleteText, danger]}>{t('general_delete')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {stored || declined > 0 ? (
          <Button
            theme={theme}
            kind="secondary"
            icon="delete-forever"
            title={t('translation_storage_delete_all')}
            busy={busy}
            onPress={confirmDeleteAll}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  spinner: { marginVertical: 24 },
  summary: { marginBottom: 12 },
  workText: { flex: 1, marginRight: 12 },
  title: { fontSize: 16, fontWeight: '600' },
  detail: { marginTop: 4 },
  delete: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  deleteText: { fontSize: 15, marginLeft: 4 },
});
