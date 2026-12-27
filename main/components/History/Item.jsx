import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { daysAgo, formatDate, formatTime } from '../../utils/dates';
import { useNavigation } from '@react-navigation/native';
import { hairline, radius } from '../../utils/tokens';

const HistoryItem = ({
  item,
  currentTheme,
  libraryDAO,
  workDAO,
  setScreens,
  settingsDAO,
  historyDAO,
  progressDAO,
  kudoHistoryDAO,
  hasChapter = true,
  chapterDAO,
}) => {
  const { t } = useTranslation();

  const formatReadTime = timestamp => {
    if (typeof timestamp !== 'number' || isNaN(timestamp)) {
      return t('general_not_applicable');
    }

    const date = new Date(timestamp);
    if (isNaN(date.getTime())) {
      return t('general_not_applicable');
    }

    const diffInDays = daysAgo(timestamp);

    if (diffInDays === 0) {
      return t('component_history_item_date_today', {
        time: formatTime(date),
      });
    } else if (diffInDays === 1) {
      return t('component_history_item_date_yesterday', {
        time: formatTime(date),
      });
    } else if (diffInDays < 7) {
      return t('component_history_item_date_day', { days: diffInDays });
    } else {
      return formatDate(date);
    }
  };

  const formatChapterRange = (start, end) => {
    if (end == null || start === end) {
      return t('component_history_item_chapter_start', { start: start + 1 });
    }
    return t('component_history_item_chapter_start_end', {
      start: start + 1,
      end: end + 1,
    });
  };

  const navigation = useNavigation();

  function handleClick() {
    if (hasChapter) {
      navigation.push('Work', {
        workId: item.workId,
        currentTheme: currentTheme,
        settingsDAO: settingsDAO,
        workDAO: workDAO,
        libraryDAO: libraryDAO,
        setScreens: setScreens,
        historyDAO: historyDAO,
        progressDAO: progressDAO,
        loadChapter: item.chapterEnd ?? item.chapter ?? 0,
        kudoHistoryDAO: kudoHistoryDAO,
        chapterDAO: chapterDAO,
      });
    } else {
      navigation.push('Work', {
        workId: item.workId,
        currentTheme: currentTheme,
        settingsDAO: settingsDAO,
        workDAO: workDAO,
        libraryDAO: libraryDAO,
        setScreens: setScreens,
        historyDAO: historyDAO,
        progressDAO: progressDAO,
        kudoHistoryDAO: kudoHistoryDAO,
        chapterDAO: chapterDAO,
      });
    }
  }

  return (
    <Pressable
      onPress={handleClick}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.historyItem,
        { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={styles.itemHeader}>
        <Text
          style={[styles.bookTitle, { color: currentTheme.textColor }]}
          numberOfLines={1}
        >
          {item.book_title || t('general_unknown_work')}
        </Text>
        <Text
          style={[styles.readTime, { color: currentTheme.placeholderColor }]}
        >
          {formatReadTime(item.date)}
        </Text>
      </View>

      <Text
        style={[styles.bookAuthor, { color: currentTheme.placeholderColor }]}
        numberOfLines={1}
      >
        {t('screen_work_by_author', { author: item.book_author || t('general_unknown_author') })}
      </Text>

      {hasChapter ? (
        <View style={styles.chapterInfo}>
          <Text
            style={[styles.chapterText, { color: currentTheme.primaryColor }]}
          >
            {formatChapterRange(item.chapter, item.chapterEnd)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  historyItem: {
    // As high as the others in its row on a tablet.
    flexGrow: 1,
    padding: 16,
    borderRadius: radius.inset,
    borderWidth: hairline,
    marginBottom: 8,
  },
  itemHeader: {
    flexDirection: 'row',
    // With large text the time goes under the title.
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  bookTitle: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
    minWidth: '55%',
    marginRight: 8,
  },
  readTime: {
    fontSize: 12,
    fontWeight: '400',
  },
  bookAuthor: {
    fontSize: 14,
    marginBottom: 8,
  },
  chapterInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chapterText: {
    fontSize: 14,
    fontWeight: '500',
  },
});

export default HistoryItem;
