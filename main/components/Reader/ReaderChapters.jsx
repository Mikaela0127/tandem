import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { onProgressSaved } from '../../storage/dao/ProgressDAO';
import { READ_AT } from '../../utils/readingProgress';
import { hairline, mono } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import { useChapterTitle, useCurrentTitles } from '../WorkScreen/useChapterTitle';
import { PanelHeader } from './ReaderPanel';

const ChapterRow = React.memo(({ index, title: name, progress, selected, titles, onOpen, theme }) => {
  const { t } = useTranslation();
  const title = useChapterTitle(name, titles);
  const textScale = useTextScale();
  const read = progress >= READ_AT;
  const state = read ? t('screen_work_chapter_read') : progress > 0 ? `${Math.round(progress * 100)}%` : '';
  return (
    <TouchableOpacity
      key={textScale}
      style={[styles.row, { borderColor: theme.borderColor }, selected && { backgroundColor: theme.inputBackground }]}
      onPress={() => onOpen(index)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <View style={styles.names}>
        <Text
          numberOfLines={2}
          style={[
            styles.name,
            { color: selected ? theme.primaryColor : read ? theme.secondaryTextColor : theme.textColor },
            selected && styles.selected,
          ]}
        >
          {title ? title.shown : name}
        </Text>
        {title && !title.numbered ? (
          <Text numberOfLines={1} style={[styles.original, { color: theme.secondaryTextColor }]}>
            {title.original}
          </Text>
        ) : null}
      </View>
      {state && !selected ? (
        <Text style={[styles.state, { color: read ? theme.secondaryTextColor : theme.primaryColor }]}>{state}</Text>
      ) : null}
    </TouchableOpacity>
  );
});

/** The chapters of a work beside its text, with the open one marked and in view. */
export default function ReaderChapters({
  workId,
  chapters,
  current,
  shown,
  titles: givenTitles,
  progressDAO,
  onOpen,
  onClose,
  theme,
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const titles = useCurrentTitles(givenTitles);
  const [progress, setProgress] = useState(() => new Map());
  useEffect(() => {
    if (!shown) return undefined;
    let live = true;
    progressDAO
      .getProgressList(workId)
      .then(list => {
        if (live) setProgress(new Map(list.map(entry => [String(entry.chapterID), entry.progress])));
      })
      .catch(err => console.error('Error loading the progress of the chapters:', err));
    return () => {
      live = false;
    };
  }, [workId, current, shown, progressDAO]);
  // The place in the chapter just left is saved a moment after the next one opens.
  useEffect(
    () =>
      onProgressSaved(save => {
        if (String(save.workId) !== String(workId)) return;
        setProgress(before => new Map(before).set(String(save.chapterID), save.progress));
      }),
    [workId],
  );

  const list = useRef(null);
  const latest = useRef(onOpen);
  latest.current = onOpen;
  const open = useCallback(index => latest.current(index), []);

  // Also when the chapter changes from the text.
  const show = useCallback(
    animated => list.current?.scrollToIndex({ index: current, viewPosition: 0.3, animated }),
    [current],
  );
  const laidOut = useRef(false);
  useEffect(() => {
    if (laidOut.current) show(true);
  }, [show]);

  return (
    <View style={styles.fill}>
      <PanelHeader title={t('screen_work_chapters_header')} onClose={onClose} theme={theme} />
      <FlatList
        ref={list}
        data={chapters}
        extraData={progress}
        keyExtractor={chapter => String(chapter.id)}
        initialNumToRender={20}
        contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}
        onLayout={() => {
          if (laidOut.current) return;
          laidOut.current = true;
          show(false);
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
          setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: false }), 60);
        }}
        renderItem={({ item, index }) => (
          <ChapterRow
            index={index}
            title={item.title}
            progress={progress.get(String(item.id)) ?? 0}
            selected={index === current}
            titles={titles}
            onOpen={open}
            theme={theme}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: hairline,
    cursor: 'pointer',
  },
  names: { flex: 1 },
  name: { fontSize: 15 },
  selected: { fontWeight: '600' },
  original: { fontSize: 12, marginTop: 2 },
  state: { ...mono, fontSize: 12 },
});
