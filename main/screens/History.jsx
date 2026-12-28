import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';

import HistoryHeader from '../components/History/Headers';
import HistoryList from '../components/History/List';
import CalendarModal from '../components/History/CalendarModal';
import EmptyState from '../components/History/Empty';
import LoadingSpinner from '../components/History/Spinner';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { radius } from '../utils/tokens';
import { dayBounds, dayKey } from '../utils/dates';
import { IS_TABLET } from '../utils/tablet';
import { useKeptPlace } from '../utils/keptPlace';
import { useContentWidth } from '../utils/shell';
import { usePageSides } from '../utils/wideLayout';
import { useTextScale } from '../utils/windowSize';
import { forLog } from '../web/hideFromLog';

const HistoryScreen = ({
  currentTheme,
  historyDAO,
  workDAO,
  libraryDAO,
  setScreens,
  settingsDAO,
  progressDAO,
  kudoHistoryDAO,
  chapterDAO,
}) => {
  const insets = useSafeAreaInsets();
  const pageSides = usePageSides();

  const navigation = useNavigation();

  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentPage, setCurrentPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  const [showCalendar, setShowCalendar] = useState(false);
  const calendarButton = useRef(null);
  const [dateRange, setDateRange] = useState({ start: null, end: null });
  // The days of the list. The calendar changes the ones above at every tap.
  const applied = useRef(dateRange);
  const [isFilterActive, setIsFilterActive] = useState(false);
  const [readingDates, setReadingDates] = useState([]);

  const { t } = useTranslation();

  const PAGE_SIZE = 20;

  useEffect(() => {
    if (historyDAO && workDAO) {
      loadInitialHistory();
      loadReadingDates();
    }
  }, [historyDAO, loadInitialHistory, loadReadingDates, workDAO]);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('doubleTap', id => {
      handleClick(history[0]);
    });

    return () => {
      subscription.remove();
    };
  }, [history]);

  const loadReadingDates = async () => {
    try {
      const datesAsTimestamps = await historyDAO.getReadingDates();
      const datesAsStrings = datesAsTimestamps.map(timestamp => {
        return dayKey(timestamp);
      });
      setReadingDates([...new Set(datesAsStrings)]);
    } catch (error) {
      console.error('Error loading reading dates:', forLog(error));
    }
  };

  const fetchAndCombineHistory = async historyData => {
    if (!historyData || historyData.length === 0) {
      return [];
    }

    const combinedHistory = await Promise.all(
      historyData.map(async item => {
        try {
          const work = await workDAO.get(item.workId);
          return {
            ...item,
            book_title: work ? work.title : t('general_unknown_work'),
            book_author: work ? work.author : t('general_unknown_author'),
          };
        } catch (error) {
          console.error(
            'Error fetching the work of a history item:',
            forLog(error),
          );
          return {
            ...item,
            book_title: t('general_unknown_work'),
            book_author: t('general_unknown_author'),
          };
        }
      }),
    );
    return combinedHistory;
  };

  // Reading in a work that lay over this page has changed it: read again as far as it is open.
  const focused = useIsFocused();
  const covered = useRef(false);
  useEffect(() => {
    const back = focused && covered.current;
    covered.current = !focused;
    if (!back || !historyDAO || !workDAO) return;
    loadInitialHistory({ pages: currentPage + 1 });
    loadReadingDates();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page is in front again
  }, [focused]);

  const loadInitialHistory = async ({ pages = 0 } = {}) => {
    const limit = Math.max(1, pages) * PAGE_SIZE;
    try {
      if (!pages) {
        setLoading(true);
        setCurrentPage(0);
      }

      let historyData;
      let count;
      const { start, end } = applied.current;
      if (isFilterActive && start) {
        const [startTimestamp, endTimestamp] = dayBounds(start, end);

        historyData = await historyDAO.getHistoryByDateRange(
          startTimestamp,
          endTimestamp,
          limit,
          0,
        );
        count = await historyDAO.getHistoryCountByDateRange(
          startTimestamp,
          endTimestamp,
        );
      } else {
        historyData = await historyDAO.getPaginatedHistory(limit, 0); // Assuming historyDAO returns items with workId
        count = await historyDAO.getTotalHistoryCount();
      }

      const combinedHistory = await fetchAndCombineHistory(historyData);
      setHistory(combinedHistory || []);
      setTotalCount(count);
      setHasMore(historyData.length === limit);
    } catch (error) {
      console.error('Error loading history:', forLog(error));
      if (!pages) setHistory([]);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreHistory = async () => {
    if (loadingMore || !hasMore) return;

    try {
      setLoadingMore(true);
      const nextPage = currentPage + 1;
      const offset = nextPage * PAGE_SIZE;

      let moreData;
      const { start, end } = applied.current;
      if (isFilterActive && start) {
        const [startTimestamp, endTimestamp] = dayBounds(start, end);

        moreData = await historyDAO.getHistoryByDateRange(
          startTimestamp,
          endTimestamp,
          PAGE_SIZE,
          offset,
        );
      } else {
        moreData = await historyDAO.getPaginatedHistory(PAGE_SIZE, offset);
      }

      if (moreData.length > 0) {
        const combinedMoreData = await fetchAndCombineHistory(moreData);
        setHistory(prev => [...prev, ...combinedMoreData]);
        setCurrentPage(nextPage);
        setHasMore(moreData.length === PAGE_SIZE);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      console.error('Error loading more history:', forLog(error));
    } finally {
      setLoadingMore(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (historyDAO && workDAO) {
      await loadInitialHistory();
      await loadReadingDates();
    }
    setRefreshing(false);
  }, [historyDAO, workDAO, loadInitialHistory, loadReadingDates]);

  const clearHistory = () => {
    Alert.alert(
      t('screen_history_clear_title'),
      t('screen_history_clear_text'),
      [
        { text: t('general_cancel'), style: 'cancel' },
        {
          text: t('screen_history_clear_button'),
          style: 'destructive',
          onPress: async () => {
            try {
              if (historyDAO) {
                await historyDAO.deleteAll();
                setHistory([]);
                setTotalCount(0);
                setHasMore(false);
                await loadReadingDates();
              }
            } catch (error) {
              console.error('Error clearing history:', forLog(error));
            }
          },
        },
      ],
      { cancelable: true },
    );
  };

  const applyDateFilter = async () => {
    applied.current = dateRange;
    try {
      setLoading(true);
      setShowCalendar(false);
      setCurrentPage(0);

      if (!dateRange.start) {
        setIsFilterActive(false);
        const historyData = await historyDAO.getPaginatedHistory(PAGE_SIZE, 0);
        const count = await historyDAO.getTotalHistoryCount();
        const combinedHistory = await fetchAndCombineHistory(historyData);
        setHistory(combinedHistory || []);
        setTotalCount(count);
        setHasMore(historyData.length === PAGE_SIZE);
      } else {
        setIsFilterActive(true);

        const [startTimestamp, endTimestamp] = dayBounds(dateRange.start, dateRange.end);

        const filteredHistory = await historyDAO.getHistoryByDateRange(
          startTimestamp,
          endTimestamp,
          PAGE_SIZE,
          0,
        );
        const count = await historyDAO.getHistoryCountByDateRange(
          startTimestamp,
          endTimestamp,
        );
        const combinedFilteredHistory = await fetchAndCombineHistory(
          filteredHistory,
        );
        setHistory(combinedFilteredHistory || []);
        setTotalCount(count);
        setHasMore(filteredHistory.length === PAGE_SIZE);
      }
    } catch (error) {
      console.error('Error applying date filter:', forLog(error));
    } finally {
      setLoading(false);
    }
  };

  function handleClick(item) {
    if (!item) return;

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
  }

  const clearDateFilter = async () => {
    setDateRange({ start: null, end: null });
    setIsFilterActive(false);
    setShowCalendar(false);

    try {
      setLoading(true);
      setCurrentPage(0);
      const historyData = await historyDAO.getPaginatedHistory(PAGE_SIZE, 0);
      const count = await historyDAO.getTotalHistoryCount();
      const combinedHistory = await fetchAndCombineHistory(historyData);
      setHistory(combinedHistory || []);
      setTotalCount(count);
      setHasMore(historyData.length === PAGE_SIZE);
    } catch (error) {
      console.error('Error loading history:', forLog(error));
      setHistory([]);
    } finally {
      setLoading(false);
    }
  };

  const textScale = useTextScale();
  const kept = useKeptPlace(`${useContentWidth()} ${textScale}`);

  // A high window can show the whole first page, with nothing left to scroll.
  const viewHeight = useRef(0);
  const contentHeight = useRef(0);
  const fill = () => {
    if (IS_TABLET && viewHeight.current > 0 && contentHeight.current > 0 && contentHeight.current <= viewHeight.current) {
      loadMoreHistory();
    }
  };

  const handleScroll = event => {
    kept.props?.onScroll(event);
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    const paddingToBottom = 20;

    if (
      layoutMeasurement.height + contentOffset.y >=
      contentSize.height - paddingToBottom
    ) {
      loadMoreHistory();
    }
  };

  if (loading) {
    return (
      <LoadingSpinner
        key={textScale}
        currentTheme={currentTheme}
        message={t('screen_history_loading')}
      />
    );
  }

  return kept.wrap(
    <>
    <View
      // Drawn anew for another text size, on a phone from above.
      key={IS_TABLET ? textScale : undefined}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      <ScrollView
        style={styles.mainContent}
        {...kept.props}
        ref={kept.list}
        onScroll={handleScroll}
        onLayout={event => {
          viewHeight.current = event.nativeEvent.layout.height;
          fill();
        }}
        onContentSizeChange={(width, height) => {
          kept.props?.onContentSizeChange(width, height);
          contentHeight.current = height;
          fill();
        }}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[currentTheme.primaryColor]}
            tintColor={currentTheme.primaryColor}
          />
        }
      >
        <View style={[styles.contentContainer, pageSides]}>
          <HistoryHeader
            currentTheme={currentTheme}
            totalCount={totalCount}
            isFilterActive={isFilterActive}
            hasHistory={history.length > 0}
            onClearHistory={clearHistory}
            onClearFilter={clearDateFilter}
          >
            {IS_TABLET && (
              <TouchableOpacity
                ref={calendarButton}
                style={[styles.calendarButton, { backgroundColor: currentTheme.buttonBackground }]}
                onPress={() => setShowCalendar(true)}
                accessibilityRole="button"
                accessibilityLabel={t('component_calendar_title')}
              >
                <Icon name="calendar-today" size={20} color={currentTheme.iconColor} />
              </TouchableOpacity>
            )}
          </HistoryHeader>

          {history.length === 0 ? (
            <EmptyState
              currentTheme={currentTheme}
              isFilterActive={isFilterActive}
            />
          ) : (
            <HistoryList
              history={history}
              currentTheme={currentTheme}
              loadingMore={loadingMore}
              hasMore={hasMore}
              settingsDAO={settingsDAO}
              workDAO={workDAO}
              libraryDAO={libraryDAO}
              setScreens={setScreens}
              historyDAO={historyDAO}
              progressDAO={progressDAO}
              kudoHistoryDAO={kudoHistoryDAO}
              chapterDAO={chapterDAO}
            />
          )}
        </View>
      </ScrollView>

      {/* Calendar Filter Button: over the list on a phone, in the header on a tablet, where
          it would cover the cards at the right. */}
      {!IS_TABLET && <TouchableOpacity
        style={[
          styles.readButtonFab,
          {
            backgroundColor: currentTheme.accentFill,
            bottom: 100 + insets.bottom,
          },
        ]}
        onPress={() => setShowCalendar(true)}
        accessibilityRole="button"
        accessibilityLabel={t('component_calendar_title')}
      >
        <Icon name="calendar-today" size={24} color={currentTheme.onAccent} />
      </TouchableOpacity>}

    </View>
    {/* Keeps the chosen days when the page is drawn anew. */}
      <CalendarModal
        visible={showCalendar}
        currentTheme={currentTheme}
        dateRange={dateRange}
        readingDates={readingDates}
        onClose={() => setShowCalendar(false)}
        onDateRangeChange={setDateRange}
        onApplyFilter={applyDateFilter}
        anchorRef={calendarButton}
      />
    </>,
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 100,
  },
  calendarButton: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  readButtonFab: {
    position: 'absolute',
    right: 16,
    bottom: 100,
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default HistoryScreen;
