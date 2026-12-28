import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { fetchMarkedLater } from '../../web/other/markedLater';
import EmptyState from '../../components/History/Empty';
import LoadFailed from '../../components/common/LoadFailed';
import { useTranslation } from 'react-i18next';
import { listedBook } from '../../utils/workFacts';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import InAppBrowser from '../../utils/inAppBrowser';
import BackButton from '../../components/common/BackButton';
import { forLog } from '../../web/hideFromLog';

export default function ReadLaterScreen({ route }) {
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
    screens,
    chapterDAO,
  } = route.params;

  const navigation = useNavigation();

  const [entries, setentries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState('med');
  const [error, setError] = useState(null);
  const [moreError, setMoreError] = useState(null);
  // Which reading of the list this is: a page that comes for an older one does not belong to it.
  const reading = useRef(0);

  const { t } = useTranslation();

  useEffect(() => {
    loadInitialEntries();
  }, []);

  const loadInitialEntries = async () => {
    const username = await getUsername();
    if (!username) {
      setError({
        message: t('screen_read_later_error_not_logged_in'),
      });
      setLoading(false);
      return;
    }

    const mine = ++reading.current;
    try {
      setLoading(true);
      setLoadingMore(false);
      setError(null);
      setMoreError(null);
      setCurrentPage(1);
      const res = await fetchMarkedLater(1);
      if (mine !== reading.current) return;
      setentries(res?.works ?? []);
      setHasMore(!!res?.hasMore);
    } catch (error) {
      console.error('Error loading marked for later entries:', forLog(error));
      if (mine !== reading.current) return;
      setentries([]);
      setError(error);
    } finally {
      if (mine === reading.current) setLoading(false);
    }
  };

  const loadMoreEntries = async (retry = false) => {
    // One that failed is asked for again when the reader says so, not at every movement of the list.
    if (loadingMore || !hasMore || (moreError && retry !== true)) return;

    const mine = reading.current;
    try {
      setLoadingMore(true);
      setMoreError(null);
      const nextPage = currentPage + 1;
      const res = await fetchMarkedLater(nextPage);

      if (mine !== reading.current) return;
      setentries(prev => [...prev, ...(res?.works ?? [])]);
      setCurrentPage(nextPage);
      setHasMore(!!res?.hasMore);
    } catch (error) {
      console.error('Error loading more bookmarks:', forLog(error));
      if (mine === reading.current) setMoreError(error);
    } finally {
      if (mine === reading.current) setLoadingMore(false);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadInitialEntries();
    setRefreshing(false);
  }, []);

  const onBack = () => {
    navigation.goBack();
  };

  const renderEntry = ({ item, index, cardWidth }) => (
    <BookCard
      cardWidth={cardWidth}
      key={index}
      book={listedBook(item, t)}
      viewMode={viewMode}
      theme={currentTheme}
      onUpdate={loadInitialEntries}
      setScreens={setScreens}
      screens={screens}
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
      <BackButton onPress={onBack} color={currentTheme.textColor} page="cards" />
      <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
        {t('screen_read_later_title')}
      </Text>

      <TouchableOpacity
        style={{ marginLeft: 'auto' }}
        onPress={() =>
          getUsername().then(usrname => {
            InAppBrowser.open(
              `https://archiveofourown.org/users/${usrname}/readings?show=to-read`,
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
          })
        }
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
          title={t('screen_read_later_error')}
          error={moreError}
          onRetry={() => loadMoreEntries(true)}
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
          {t('screen_read_later_loading_more')}
        </Text>
      </View>
    );
  };

  if (loading) {
    return (
      <LoadingSpinner
        currentTheme={currentTheme}
        message={t('screen_read_later_loading')}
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
        <LoadFailed
          theme={currentTheme}
          title={t('screen_read_later_error')}
          error={error}
          onRetry={loadInitialEntries}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          currentTheme={currentTheme}
          textLine1={t('screen_read_later_empty')}
          textLine2={t('screen_read_later_empty_sub')}
        />
      ) : (
        <WorkList
          theme={currentTheme}
          data={entries}
          renderItem={renderEntry}
          keyExtractor={(item, index) => `${item.id || index}`}
          onEndReached={loadMoreEntries}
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
});
