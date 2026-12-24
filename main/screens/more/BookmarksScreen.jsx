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
import { fetchBookmarks } from '../../web/other/bookmarks';
import BookCard from '../../components/Library/BookCard';
import WorkList from '../../components/Library/WorkList';
import LoadingSpinner from '../../components/History/Spinner';
import { getUsername } from '../../storage/Credentials';
import EmptyState from '../../components/History/Empty';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/dates';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import { IS_TABLET } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';

export default function BookmarksScreen({ route }) {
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
  const [bookmarks, setBookmarks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState('med');
  const [error, setError] = useState(null);

  const { t } = useTranslation();

  const PAGE_SIZE = 20;

  useEffect(() => {
    loadInitialBookmarks();
  }, [loadInitialBookmarks]);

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
        ? formatDate(work.updated)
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

  const loadInitialBookmarks = async () => {
    let usrname = username;

    if (!username) usrname = await getUsername();

    if (!usrname) {
      setError({ message: t('screen_bookmarks_error_not_logged_in') });
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setCurrentPage(1);
      const res = pseud
        ? await fetchBookmarks(1, username, pseud)
        : username
        ? await fetchBookmarks(1, username)
        : await fetchBookmarks(1);
      setBookmarks(res || []);
      setHasMore((res?.length || 0) === PAGE_SIZE);
    } catch (error) {
      console.error('Error loading bookmarks:', error);
      setBookmarks([]);
      setError(error);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreBookmarks = async () => {
    if (loadingMore || !hasMore) return;

    try {
      setLoadingMore(true);
      const nextPage = currentPage + 1;
      const res = pseud
        ? await fetchBookmarks(nextPage, username, pseud)
        : username
        ? await fetchBookmarks(nextPage, username)
        : await fetchBookmarks(nextPage);
      const moreData = res || [];

      if (moreData.length > 0) {
        setBookmarks(prev => [...prev, ...moreData]);
        setCurrentPage(nextPage);
        setHasMore(moreData.length === PAGE_SIZE);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      console.error('Error loading more bookmarks:', error);
      setError(error);
    } finally {
      setLoadingMore(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadInitialBookmarks();
    setRefreshing(false);
  }, []);

  const navigation = useNavigation();

  const onBack = () => {
    navigation.goBack();
  };

  const renderBookmark = ({ item, index, cardWidth }) => (
    <BookCard
      cardWidth={cardWidth}
      key={index}
      book={formatWork(item)}
      viewMode={viewMode}
      theme={currentTheme}
      onUpdate={loadInitialBookmarks}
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
          ? t('screen_bookmarks_title_username', { username: username })
          : t('screen_bookmarks_title')}
      </Text>

      <TouchableOpacity
        style={{ marginLeft: 'auto' }}
        onPress={() => {
          username
            ? InAppBrowser.open(`https://archiveofourown.org/users/${username}/bookmarks`, {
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
                `https://archiveofourown.org/users/${usrname}/bookmarks`,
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

  const rennderError = () => {
    return (
      <View
        style={[
          styles.centerContainer,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View
          style={[
            styles.errorContainer,
            IS_TABLET && { maxWidth: 480 },
            {
              backgroundColor: currentTheme.cardBackground,
              borderColor: currentTheme.borderColor,
            },
          ]}
        >
          <Text style={[styles.errorTitle, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('screen_bookmarks_error')}
          </Text>
          <Text
            style={[
              styles.errorMessage,
              { color: currentTheme.secondaryTextColor },
            ]}
          >
            {error.message}
          </Text>
          <TouchableOpacity
            style={[
              styles.retryButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={() => loadInitialBookmarks()}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderFooter = () => {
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
          {t('screen_bookmarks_loading_more')}
        </Text>
      </View>
    );
  };

  if (loading) {
    return (
      <LoadingSpinner
        currentTheme={currentTheme}
        message={t('screen_bookmarks_loading')}
      />
    );
  }

  return (
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      {renderHeader()}

      {error ? (
        rennderError()
      ) : bookmarks.length === 0 ? (
        <EmptyState
          currentTheme={currentTheme}
          textLine1={t('screen_bookmarks_empty_title')}
          textLine2={t('screen_bookmarks_empty_subtitle')}
        />
      ) : (
        <WorkList
          data={bookmarks}
          renderItem={renderBookmark}
          keyExtractor={(item, index) => `${item.id || index}`}
          onEndReached={loadMoreBookmarks}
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
  },
  errorContainer: {
    padding: 24,
    borderRadius: radius.surface,
    borderWidth: hairline,
    alignItems: 'center',
    maxWidth: '90%',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 8,
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.controlInner,
  },
  retryButtonText: {
    fontWeight: '600',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  }
});
