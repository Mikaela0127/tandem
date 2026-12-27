import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import BookCard from '../../components/Library/BookCard';
import WorkList from '../../components/Library/WorkList';
import LoadingSpinner from '../../components/History/Spinner';
import { getUsername } from '../../storage/Credentials';
import { fetchUserWorks } from '../../web/user/userWorks';
import EmptyState from '../../components/History/Empty';
import LoadFailed from '../../components/common/LoadFailed';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../../utils/dates';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import InAppBrowser from '../../utils/inAppBrowser';

export default function UserWorkScreen({ route }) {
  const [bookmarks, setBookmarks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState('med');
  const [error, setError] = useState(null);
  const [moreError, setMoreError] = useState(null);

  const { t } = useTranslation();

  const {
    setScreens,
    currentTheme,
    workDAO,
    libraryDAO,
    historyDAO,
    settingsDAO,
    progressDAO,
    kudoHistoryDAO,
    openTagSearch,
    username,
    chapterDAO,
    pseud,
  } = route.params;

  useEffect(() => {
    loadInitialUserWork();
  }, []);

  const formatWork = work => {
    return {
      id: work.id,
      title: work.title,
      author: work.author,
      rating: work.rating,
      category: work.category,
      warningStatus: work.warningStatus,
      isCompleted: work.isCompleted,
      tags: work.tags,
      warnings: work.warnings,
      description: work.description,
      lastUpdated: work.updated
        ? formatAO3Date(work.updated)
        : t('general_unknown'),
      likes: work.kudos,
      bookmarks: work.bookmarks,
      words: work.words,
      views: work.hits,
      language: work.language,
      currentChapter: work.currentChapter,
      chapterCount: work.chapterCount,
      dateAdded: undefined,
      collection: undefined,
      readIndex: undefined,
      lastRead: undefined,
    };
  };

  const loadInitialUserWork = async () => {
    try {
      setLoading(true);
      setError(null);
      setMoreError(null);
      setCurrentPage(1);
      const res = pseud
        ? await fetchUserWorks(1, username, pseud)
        : username
        ? await fetchUserWorks(1, username)
        : await fetchUserWorks(1);
      setBookmarks(res?.works ?? []);
      setHasMore(!!res?.hasMore);
    } catch (error) {
      console.error('Error loading works:', error);
      setBookmarks([]);
      setError(error);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreWorks = async (retry = false) => {
    // One that failed is asked for again when the reader says so, not at every movement of the list.
    if (loadingMore || !hasMore || (moreError && retry !== true)) return;

    try {
      setLoadingMore(true);
      setMoreError(null);
      const nextPage = currentPage + 1;
      const res = pseud
        ? await fetchUserWorks(nextPage, username, pseud)
        : username
        ? await fetchUserWorks(nextPage, username)
        : await fetchUserWorks(nextPage);

      setBookmarks(prev => [...prev, ...(res?.works ?? [])]);
      setCurrentPage(nextPage);
      setHasMore(!!res?.hasMore);
    } catch (error) {
      console.error('Error loading more works:', error);
      setMoreError(error);
    } finally {
      setLoadingMore(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadInitialUserWork();
    setRefreshing(false);
  }, []);

  const navigation = useNavigation();

  const onBack = () => {
    navigation.goBack();
  };

  const renderWork = ({ item, index, cardWidth }) => (
    <BookCard
      cardWidth={cardWidth}
      key={index}
      book={formatWork(item)}
      viewMode={viewMode}
      theme={currentTheme}
      onUpdate={loadInitialUserWork}
      setScreens={setScreens}
      libraryDAO={libraryDAO}
      workDAO={workDAO}
      settingsDAO={settingsDAO}
      historyDAO={historyDAO}
      progressDAO={progressDAO}
      kudoHistoryDAO={kudoHistoryDAO}
      openTagSearch={openTagSearch}
      showDate={false}
      chapterDAO={chapterDAO}
    />
  );

  const renderHeader = () => (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('general_back')}
      >
        <Icon name="arrow-back" size={24} color={currentTheme.textColor} />
      </TouchableOpacity>
      <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
        {username
          ? t('screen_user_works_title_username', { username })
          : t('screen_user_works_title')}
      </Text>

      <TouchableOpacity
        style={{ marginLeft: 'auto' }}
        onPress={() => {
          username
            ? InAppBrowser.open(`https://archiveofourown.org/users/${username}/works`, {
              // Android
              showTitle: true,
              toolbarColor: currentTheme.backgroundColor,
              enableUrlBarHiding: true,
              enableDefaultShare: true,
              forceCloseOnRedirection: false,
              // iOS
              dismissButtonStyle: 'close',
              preferredBarTintColor: currentTheme.backgroundColor,
              preferredControlTintColor: currentTheme.textColor,
            })
            : getUsername().then(usrname => {
              InAppBrowser.open(
                `https://archiveofourown.org/users/${usrname}/works`,
                {
                  // Android
                  showTitle: true,
                  toolbarColor: currentTheme.backgroundColor,
                  enableUrlBarHiding: true,
                  enableDefaultShare: true,
                  forceCloseOnRedirection: false,
                  // iOS
                  dismissButtonStyle: 'close',
                  preferredBarTintColor: currentTheme.backgroundColor,
                  preferredControlTintColor: currentTheme.textColor,
                },
              );
            });
        }}
        accessibilityRole="link"
        accessibilityLabel={t('general_open_on_ao3')}
      >
        <Icon name="link" size={24} color={currentTheme.textColor} />
      </TouchableOpacity>
    </View>
  );

  const renderFooter = () => {
    if (moreError) {
      return (
        <LoadFailed
          theme={currentTheme}
          title={t('screen_browse_error')}
          error={moreError}
          onRetry={() => loadMoreWorks(true)}
          more
        />
      );
    }
    if (!loadingMore) return null;
    return (
      <View style={styles.loadingMore}>
        <ActivityIndicator size="small" color={currentTheme.primaryColor} />
        <Text
          style={[
            styles.loadingMoreText,
            { color: currentTheme.placeholderColor },
          ]}
        >
          {t('component_list_loading_more')}
        </Text>
      </View>
    );
  };

  if (loading) {
    return (
      <LoadingSpinner currentTheme={currentTheme} message={t('screen_browse_loading')} />
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: currentTheme.backgroundColor }}>
      <View style={styles.container}>
        {renderHeader()}

        {error ? (
          <LoadFailed theme={currentTheme} title={t('screen_browse_error')} error={error} onRetry={loadInitialUserWork} />
        ) : bookmarks.length === 0 ? (
          <EmptyState
            currentTheme={currentTheme}
            textLine1={t('screen_user_works_empty')}
            textLine2={t('screen_user_works_empty_sub')}
          />
        ) : (
          <WorkList
            theme={currentTheme}
            data={bookmarks}
            renderItem={renderWork}
            keyExtractor={(item, index) => `${item.id || index}`}
            onEndReached={loadMoreWorks}
            onEndReachedThreshold={0.1}
            ListFooterComponent={renderFooter}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[currentTheme.primaryColor]}
                tintColor={currentTheme.primaryColor}
              />
            }
            contentContainerStyle={styles.contentContainer}
            scrollEventThrottle={16}
            removeClippedSubviews={true}
            maxToRenderPerBatch={10}
            updateCellsBatchingPeriod={50}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
    width: "80%",
  },
  loadingText: {
    textAlign: 'center',
    marginTop: 16,
    fontStyle: 'italic',
  },
  loadingMore: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  loadingMoreText: {
    fontSize: 14,
  },
  infoText: {
    width: '100%',
    textAlign: 'center',
    fontSize: 20,
  },
  icon: {
    paddingBottom: "10%",
  },
  infoContainer: {
    height: "90%",
    alignItems: "center",
    justifyContent: "center"
  }
});
