import React, { useEffect, useState } from 'react';
import {
  DeviceEventEmitter,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import UpdateBookCard from '../components/Update/UpdateBookCard';
import DayGroup from '../components/common/DayGroup';
import { onlyChapterId } from '../storage/chapterIds';
import { getJsonSettings } from '../storage/jsonSettings';
import { run } from '../web/updater';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { hairline, radius } from '../utils/tokens';
import { useKeptPlace } from '../utils/keptPlace';
import { useContentWidth, useOwnTitle } from '../utils/shell';
import { IS_TABLET } from '../utils/tablet';
import { usePageSides, useWideLayout } from '../utils/wideLayout';
import { useTextScale } from '../utils/windowSize';
import SidebarButton from '../components/app/SidebarButton';
import { forLog } from '../web/hideFromLog';

const UpdateScreen = ({
  currentTheme,
  updateDAO,
  workDAO,
  setScreens,
  screens,
  libraryDAO,
  settingsDAO,
  historyDAO,
  progressDAO,
  kudoHistoryDAO,
  openTagSearch,
  databaseObj,
  chapterDAO,
  newsTaps,
}) => {
  const [updates, setUpdates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastCheck, setLastCheck] = useState(null);
  const [timesNamed, setTimesNamed] = useState(0);

  const navigation = useNavigation();
  const pageSides = usePageSides();
  const ownTitle = useOwnTitle();
  const inRows = useWideLayout().columns > 1;
  const textScale = useTextScale();
  const kept = useKeptPlace(`${useContentWidth()} ${textScale}`);

  const { t } = useTranslation();

  // Also when a tap on a notification leads here with the page on show.
  useEffect(() => {
    loadUpdates();
  }, [updateDAO, newsTaps, timesNamed]);

  const loadUpdates = async () => {
    try {
      if (updateDAO) {
        const settings = await getJsonSettings();
        const allUpdates = await updateDAO.getAll();
        setLastCheck(settings.lastCheck);
        // Sort updates by date descending (newest first)
        setUpdates(allUpdates.sort((a, b) => b.date - a.date));
      }
    } catch (error) {
      console.error('Error loading updates:', forLog(error));
    } finally {
      setLoading(false);
    }
  };

  // An update can give the only chapter of a work another id: its entry has that one then.
  useEffect(() => {
    const only = updates.filter(({ workId, chapterID }) => chapterID === onlyChapterId(workId));
    if (!only.length) return undefined;
    const sub = DeviceEventEmitter.addListener('chapters_named', named => {
      if (only.some(({ workId }) => String(workId) === String(named.workId))) setTimesNamed(times => times + 1);
    });
    return () => sub.remove();
  }, [updates]);

  const handleManualUpdate = async () => {
    setRefreshing(true);
    try {
      await run(databaseObj);
      await loadUpdates();
    } catch (error) {
      console.error('Error running manual update:', forLog(error));
    } finally {
      setRefreshing(false);
    }
  };

  const formatRelativeTime = date => {
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return t('screen_update_time_now');
    if (diffMins < 60) return t('screen_update_time_minute', { count: diffMins });
    if (diffHours < 24) return t('screen_update_time_hour', { count: diffHours });
    return t('screen_update_time_day', { count: diffDays });
  };

  const groupUpdatesByDate = updatesList => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const groups = {
      today: [],
      yesterday: [],
      older: [],
    };

    updatesList.forEach(update => {
      const updateDate = new Date(update.date);
      updateDate.setHours(0, 0, 0, 0);

      if (updateDate.getTime() === today.getTime()) {
        groups.today.push(update);
      } else if (updateDate.getTime() === yesterday.getTime()) {
        groups.yesterday.push(update);
      } else {
        groups.older.push(update);
      }
    });

    return groups;
  };

  const handleUpdatePress = async update => {
    let loadChapterIndex = null;

    if (update.chapterNumber) {
      try {
        const work = await workDAO.get(update.workId);

        if (work && work.chapters) {
          const targetNum = parseInt(update.chapterNumber);
          const idx = work.chapters.findIndex(c => c.number === targetNum);

          if (idx !== -1) {
            loadChapterIndex = idx;
          } else {
            loadChapterIndex = targetNum - 1;
          }
        }
      } catch (e) {
        console.log('Error finding chapter index', forLog(e));
        loadChapterIndex = update.chapterNumber - 1;
      }
    }

    navigation.push('Work', {
      workId: update.workId,
      currentTheme: currentTheme,
      libraryDAO: libraryDAO,
      workDAO: workDAO,
      setScreens: setScreens,
      settingsDAO: settingsDAO,
      historyDAO: historyDAO,
      progressDAO: progressDAO,
      kudoHistoryDAO: kudoHistoryDAO,
      openTagSearch: openTagSearch,
      loadChapter: loadChapterIndex,
      chapterDAO: chapterDAO,
    });
  };

  if (loading) {
    return (
      <View
        key={textScale}
        style={[
          styles.centerContainer,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <Text style={[styles.loadingText, { color: currentTheme.textColor }]}>
          {t('screen_update_loading')}
        </Text>
      </View>
    );
  }

  const groupedUpdates = groupUpdatesByDate(updates);

  return kept.wrap(
    <View
      // Drawn anew for another text size, on a phone from above.
      key={IS_TABLET ? textScale : undefined}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      {/* Header with last update time and refresh button */}
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: currentTheme.headerBackground,
            borderBottomColor: currentTheme.borderColor,
          },
        ]}
      >
        <View style={[styles.headerContent, pageSides]}>
          <SidebarButton theme={currentTheme} />
          <View style={styles.headerLeft}>
            {ownTitle && (
              <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
                {t('navigation_update')}
              </Text>
            )}
            {!!lastCheck && (
              <Text
                style={[
                  styles.lastUpdateText,
                  { color: currentTheme.secondaryTextColor },
                ]}
              >
                {t('screen_update_last_updated', { last_update: formatRelativeTime(new Date(lastCheck)) })}
              </Text>
            )}
          </View>
          <TouchableOpacity
            style={[
              styles.refreshButton,
              { backgroundColor: currentTheme.buttonBackground },
            ]}
            onPress={handleManualUpdate}
            disabled={refreshing}
            accessibilityRole="button"
            accessibilityLabel={t('screen_work_refresh')}
            accessibilityState={{ busy: refreshing }}
          >
            <Icon
              name="refresh"
              size={24}
              color={
                refreshing
                  ? currentTheme.placeholderColor
                  : currentTheme.iconColor
              }
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        // Then from the top, where the new ones are.
        key={newsTaps}
        style={styles.scrollView}
        {...kept.props}
        ref={kept.list}
        contentContainerStyle={pageSides}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleManualUpdate}
            colors={[currentTheme.primaryColor]}
            tintColor={currentTheme.primaryColor}
            progressBackgroundColor={currentTheme.cardBackground}
          />
        }
      >
        {updates.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon
              name="check-circle"
              size={64}
              color={currentTheme.placeholderColor}
            />
            <Text style={[styles.emptyText, { color: currentTheme.textColor }]}>
              {t('screen_update_no_update')}
            </Text>
            <Text
              style={[
                styles.emptySubtext,
                { color: currentTheme.secondaryTextColor },
              ]}
            >
              {t('screen_update_no_update_sub')}
            </Text>
          </View>
        ) : (
          <>
            {[
              ['today', t('screen_update_today')],
              ['yesterday', t('screen_update_yesterday')],
              ['older', t('screen_update_earlier')],
            ].map(([group, title]) =>
              groupedUpdates[group].length === 0 ? null : (
                <DayGroup
                  key={group}
                  title={title}
                  theme={currentTheme}
                  style={styles.section}
                  titleStyle={styles.sectionTitle}
                >
                  {groupedUpdates[group].map(update => (
                    <UpdateBookCard
                      key={update.id}
                      update={update}
                      workDAO={workDAO}
                      theme={currentTheme}
                      onPress={() => handleUpdatePress(update)}
                      style={inRows && styles.cardInRow}
                    />
                  ))}
                </DayGroup>
              ),
            )}
          </>
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>
    </View>,
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBar: {
    borderBottomWidth: hairline,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerLeft: {
    flex: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginBottom: 2,
  },
  lastUpdateText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  refreshButton: {
    padding: 8,
    borderRadius: radius.pill,
  },
  scrollView: {
    flex: 1,
  },
  section: {
    marginTop: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginHorizontal: 16,
    marginBottom: 8,
  },
  cardInRow: {
    flexGrow: 1,
    marginHorizontal: 0,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 100,
    paddingHorizontal: 32,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    marginTop: 8,
    textAlign: 'center',
  },
  loadingText: {
    fontSize: 16,
  },
  bottomPadding: {
    height: 100,
  },
});

export default UpdateScreen;
