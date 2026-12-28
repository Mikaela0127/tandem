import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { onProgressSaved } from '../../storage/dao/ProgressDAO';
import { useJustChanged } from '../../utils/justChanged';
import { READ_AT } from '../../utils/readingProgress';
import { hairline, mono } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import { useChapterTitle, useCurrentTitles } from '../WorkScreen/useChapterTitle';
import { PanelHeader } from './ReaderPanel';
import { forLog } from '../../web/hideFromLog';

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

const ROW = 52; // the height of a row with a short name, the lowest there is
const HOLD = { minIndexForVisible: 0 };

// How many rows it takes to fill the window, and how many surely show in it at once.
function rowsOf(textScale) {
  const { height } = Dimensions.get('window');
  return { fill: Math.ceil(height / ROW), sure: Math.max(1, Math.floor((height - 110) / (70 * textScale))) };
}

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
      .catch(err => console.error('Error loading the progress of the chapters:', forLog(err)));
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

  const latest = useRef(onOpen);
  latest.current = onOpen;
  const justOpened = useJustChanged();
  const open = useCallback(
    index => {
      if (!justOpened()) latest.current(index);
    },
    [justOpened],
  );

  // At first the list has only the chapters from a little before the open one on: in a long work it
  // would have to run through all rows up to there, a screen at a time. The others come right after,
  // and it stays where it is.
  const list = useRef(null);
  const textScale = useTextScale();
  const [{ fill, sure }] = useState(() => rowsOf(textScale));
  const [first, setFirst] = useState(() =>
    Math.max(0, Math.min(current - Math.floor(sure / 3), chapters.length - fill)),
  );
  const rows = useMemo(() => (first ? chapters.slice(first) : chapters), [chapters, first]);
  // Near the end too few rows follow: then it is moved to the open one, and not seen before.
  const [placed, setPlaced] = useState(current - first < sure);
  const later = useRef(null);
  useEffect(() => () => clearTimeout(later.current), []);
  const getRest = () => {
    clearTimeout(later.current);
    // The list loses its place if this falls together with a step of its own: not in the same
    // moment as other timers.
    later.current = setTimeout(() => requestAnimationFrame(() => setFirst(0)), 100);
  };
  const show = animated => {
    clearTimeout(later.current);
    later.current = null;
    if (current < first) {
      // Read back, while the list was away and got no others.
      setFirst(0);
      setPlaced(false);
      return;
    }
    list.current?.scrollToIndex({ index: current - first, viewPosition: 0.3, animated });
    if (later.current) return; // it did not know the row's place yet, and tries again
    setPlaced(true);
    if (first) getRest();
  };
  const latestShow = useRef(show);
  latestShow.current = show;
  // Also when the chapter changes from the text. Away from the screen the rows have no places.
  const at = useRef(current);
  useEffect(() => {
    if (!placed || !shown || at.current === current) return;
    at.current = current;
    latestShow.current(true);
  }, [current, placed, shown]);

  return (
    <View style={styles.fill}>
      <PanelHeader title={t('screen_work_chapters_header')} onClose={onClose} theme={theme} />
      <FlatList
        ref={list}
        data={rows}
        extraData={progress}
        keyExtractor={chapter => String(chapter.id)}
        initialNumToRender={fill}
        windowSize={first ? 1 : undefined}
        maintainVisibleContentPosition={HOLD}
        style={!placed && styles.notYet}
        contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}
        onContentSizeChange={() => {
          if (!placed) show(false);
          else if (first) getRest();
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // The row is not there yet.
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
          later.current = setTimeout(() => latestShow.current(false), 30);
        }}
        renderItem={({ item, index }) => (
          <ChapterRow
            index={index + first}
            title={item.title}
            progress={progress.get(String(item.id)) ?? 0}
            selected={index + first === current}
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
  notYet: { opacity: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: ROW,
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
