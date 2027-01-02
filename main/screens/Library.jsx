import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../components/common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import BookCard from '../components/Library/BookCard';
import WorkList from '../components/Library/WorkList';
import { useLibraryRefresh } from '../components/Library/useLibraryRefresh';
import CategorySelectionModal from '../components/WorkScreen/CategorySelectionModal.jsx';
import { getJsonSettings } from '../storage/jsonSettings';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../utils/dates';
import { errorText } from '../utils/errorText';
import { useNavigation } from '@react-navigation/native';
import { backdropColor, dialogShadow, hairline, radius } from '../utils/tokens';
import { useShell } from '../utils/shell';
import { useTextScale } from '../utils/windowSize';
import { IS_TABLET } from '../utils/tablet';
import Popover from '../components/common/Popover';
import { forLog } from '../web/hideFromLog';

const SortIcon = ({ color, size }) => (
  <View
    style={{
      width: size,
      height: size,
      justifyContent: 'center',
      alignItems: 'center',
    }}
  >
    <View
      style={{
        width: size * 0.8,
        height: size * 0.1,
        backgroundColor: color,
        borderRadius: radius.pill,
        marginBottom: size * 0.15,
      }}
    />
    <View
      style={{
        width: size * 0.6,
        height: size * 0.1,
        backgroundColor: color,
        borderRadius: radius.pill,
        marginBottom: size * 0.15,
      }}
    />
    <View
      style={{
        width: size * 0.4,
        height: size * 0.1,
        backgroundColor: color,
        borderRadius: radius.pill,
      }}
    />
  </View>
);

const LibraryScreen = ({
                         searchTerm,
                         setSearchTerm,
                         currentTheme,
                         viewMode,
                         setIsAddWorkModalOpen,
                         libraryDAO,
                         workDAO,
                         setScreens,
                         screens,
                         setActiveScreen,
                         settingsDAO,
                         historyDAO,
                         progressDAO,
                         kudoHistoryDAO,
                         openTagSearch,
                         chapterDAO,
                         selectedCollection,
                         setSelectedCollection
                       }) => {
  const [works, setWorks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterLoading, setFilterLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const textScale = useTextScale();
  const [isSearching, setIsSearching] = useState(false);

  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const [sortType, setSortType] = useState('lastRead');
  const [collectionsWithCounts, setCollectionsWithCounts] = useState([]);
  const [allCollections, setAllCollections] = useState([]);
  const [showSortModal, setShowSortModal] = useState(false);
  const [showAllCollectionsModal, setShowAllCollectionsModal] = useState(false);

  const [jsonSettings, setJsonSettings] = useState();

  const pageSize = 20;
  const pages = useRef(1);
  // Loads can overlap. Only the one asked for last may change the list.
  const latestLoad = useRef(0);
  const latestCollections = useRef(0);
  const quietLoad = useRef(false);

  const { t } = useTranslation();
  const { kind } = useShell();
  const sortButton = useRef(null);
  const categoriesButton = useRef(null);

  const navigation = useNavigation();

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('doubleTap', (id) => {
      navigation.push("ReadLater", {
        setScreens: setScreens,
        currentTheme: currentTheme,
        workDAO: workDAO,
        libraryDAO: libraryDAO,
        historyDAO: historyDAO,
        settingsDAO: settingsDAO,
        progressDAO: progressDAO,
        kudoHistoryDAO: kudoHistoryDAO,
        screens: screens,
        chapterDAO: chapterDAO,
      });
    })

    return () => {
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    if (libraryDAO) {
      loadCollections();
    }
  }, [libraryDAO]);

  useEffect(() => {
    if (libraryDAO && workDAO) {
      loadWorks(true, true);
    }
  }, [searchTerm, sortType, selectedCollection, libraryDAO, workDAO]);

  const loadCollections = async () => {
    latestCollections.current += 1;
    const mine = latestCollections.current;
    try {
      const collections = await libraryDAO.getCollectionsWithCounts();
      if (mine !== latestCollections.current) return;
      setAllCollections(collections.map(c => c.name));
      setCollectionsWithCounts(collections);
      // The chosen category was renamed, deleted or lost its last work: its button is gone.
      setSelectedCollection(chosen =>
        chosen && !collections.some(c => c.name === chosen) ? null : chosen);
    } catch (err) {
      console.error('Error loading collections:', forLog(err));
    }
  };

  // `quiet` reads the pages on show again and leaves the list in place meanwhile.
  const loadWorks = async (reset = false, isFilter = false, quiet = false) => {
    if (!reset && !quiet && loadingMore) return;
    if (!reset && !quiet && !hasMore) return;

    const more = !reset && !quiet;
    if (more) {
      pages.current += 1;
      // A page read now would not fit the list the quiet load is about to replace:
      // read them all again instead, the new one too.
      quiet = quietLoad.current;
    }
    quietLoad.current = quiet;

    latestLoad.current += 1;
    const mine = latestLoad.current;
    const isLatest = () => mine === latestLoad.current;

    try {
      if (reset && !isFilter) {
        setLoading(true);
      }
      if (reset && isFilter) {
        setFilterLoading(true);
      }
      if (reset) {
        pages.current = 1;
        setWorks([]);
        setHasMore(true);
        setError(null);
      } else if (more) {
        setLoadingMore(true);
      }

      const pageToLoad = quiet ? 1 : pages.current;
      const size = quiet ? pages.current * pageSize : pageSize;

      let libraryEntries;
      let count;

      if (searchTerm && searchTerm.trim()) {
        setIsSearching(true);
        libraryEntries = await libraryDAO.search(
          searchTerm.trim(),
          pageToLoad,
          size,
          sortType,
          selectedCollection
        );
        count = await libraryDAO.getSearchCount(
          searchTerm.trim(),
          selectedCollection
        );
      } else {
        setIsSearching(false);
        libraryEntries = await libraryDAO.getByPage(
          pageToLoad,
          size,
          sortType,
          selectedCollection
        );
        count = await libraryDAO.getTotalCount(selectedCollection);
      }

      // With the works, so a card has its final height at once.
      const readings = await progressDAO
        ?.readingIn(libraryEntries.map(entry => entry.work.id))
        .catch(() => null);

      const worksWithLibraryData = [];
      for (const entry of libraryEntries) {
        try {
          const work = await workDAO.get(entry.work.id);
          if (work) {
            worksWithLibraryData.push({
              work: work,
              library: entry.library,
              reading: readings?.get(String(work.id)),
            });
          }
        } catch (err) {
          console.error('Error fetching a work:', forLog(err));
        }
      }

      if (!isLatest()) return;

      if (reset || quiet) {
        setWorks(worksWithLibraryData);
        setTotalCount(count);
        setError(null);
      } else {
        setWorks(prevWorks => [...prevWorks, ...worksWithLibraryData]);
      }

      const isLastPage = libraryEntries.length < size;
      setHasMore(!isLastPage);

      setJsonSettings(await getJsonSettings())
    } catch (err) {
      console.error('Error loading works:', forLog(err));
      if (!isLatest()) return;
      setError(err);
    } finally {
      if (isLatest()) {
        quietLoad.current = false;
        setLoading(false);
        setFilterLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  };

  useLibraryRefresh(() => {
    if (!libraryDAO || !workDAO) return;
    loadCollections();
    loadWorks(false, false, true);
  });

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadWorks(true);
  }, [searchTerm, sortType, selectedCollection]);

  const handleLoadMore = useCallback(() => {
    if (!loading && !loadingMore && hasMore && works.length > 0) {
      loadWorks(false);
    }
  }, [loading, loadingMore, hasMore, works.length, loadWorks]);

  const handleGoToBrowse = () => {
    setActiveScreen('browse');
  };

  const formatWork = (workData) => {
    const { work, library } = workData;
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
      descriptionHTML: work.descriptionHTML,
      lastUpdated: work.updated ? formatAO3Date(work.updated) : t('general_unknown'),
      likes: work.kudos,
      bookmarks: work.bookmarks,
      words: work.words,
      views: work.hits,
      language: work.language,
      currentChapter: work.currentChapter,
      chapterCount: work.chapterCount,
      dateAdded: library.dateAdded,
      collection: library.collection,
      readIndex: library.readIndex
    };
  };

  const handleSortChange = (newSortType) => {
    setSortType(newSortType);
    setShowSortModal(false);
  };

  const handleCollectionFilter = (collection) => {
    setSelectedCollection(collection === selectedCollection ? null : collection);
  };

  const handleCollectionSelect = (collection) => {
    setSelectedCollection(collection);
    setShowAllCollectionsModal(false);
  };

  const getSortDisplayName = (sort) => {
    switch (sort) {
      case 'lastRead': return t("screen_library_sort_selector_read");
      case 'alphabetical': return t("screen_library_sort_selector_alphabetical");
      case 'dateAdded': return t("screen_library_sort_selector_date");
      default: return t("screen_library_select_category_modal_title");
    }
  };

  const getTopCollections = () => {
    return collectionsWithCounts.slice(0, 3);
  };

  const hasMoreThanThreeCollections = collectionsWithCounts.length > 3;

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      <View style={styles.titleContainer}>
        <Text
          style={[styles.title, { color: currentTheme.textColor }]}
          accessibilityRole="header"
        >
          {t('screen_library_title')}
        </Text>
        <TouchableOpacity
          ref={sortButton}
          style={[
            styles.sortButton,
            {
              backgroundColor: currentTheme.cardBackground,
              borderColor: currentTheme.borderColor,
            },
          ]}
          onPress={() => setShowSortModal(true)}
          accessibilityRole="button"
          accessibilityLabel={`${t('screen_library_sort_menu_title')}: ${getSortDisplayName(sortType)}`}
        >
          <SortIcon color={currentTheme.textColor} size={16} />
          <Text
            style={[styles.sortButtonText, { color: currentTheme.textColor }]}
          >
            {getSortDisplayName(sortType)}
          </Text>
        </TouchableOpacity>
      </View>
      <Text style={[styles.subtitle, { color: currentTheme.placeholderColor }]}>
        {t('screen_library_subtitle', { count: totalCount })}
        {selectedCollection &&
          t('screen_library_subtitle_collection', {
            collection: selectedCollection,
          })}
        {isSearching &&
          t('screen_library_subtitle_match_filter', {
            query: searchTerm,
          })}
      </Text>

      {/* The whole sidebar has them all. */}
      {allCollections.length > 1 && kind !== 'full' && (
        <View style={styles.collectionsContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.collectionsScroll}
          >
            <TouchableOpacity
              style={[
                styles.collectionChip,
                {
                  backgroundColor:
                    !selectedCollection
                      ? currentTheme.accentFill
                      : currentTheme.cardBackground,
                },
                { borderColor: currentTheme.borderColor },
              ]}
              onPress={() => handleCollectionFilter(null)}
              accessibilityRole="radio"
              accessibilityState={{ checked: !selectedCollection }}
            >
              <Text
                style={[
                  styles.collectionChipText,
                  {
                    color:
                      !selectedCollection
                        ? currentTheme.onAccent
                        : currentTheme.textColor,
                  },
                ]}
              >
                {t('screen_library_all')}
              </Text>
            </TouchableOpacity>

            {getTopCollections().map(collectionData => (
              <TouchableOpacity
                key={collectionData.name}
                style={[
                  styles.collectionChip,
                  {
                    backgroundColor:
                      selectedCollection === collectionData.name
                        ? currentTheme.accentFill
                        : currentTheme.cardBackground,
                  },
                  { borderColor: currentTheme.borderColor },
                ]}
                onPress={() => handleCollectionFilter(collectionData.name)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selectedCollection === collectionData.name }}
              >
                <Text
                  style={[
                    styles.collectionChipText,
                    {
                      color:
                        selectedCollection === collectionData.name
                          ? currentTheme.onAccent
                          : currentTheme.textColor,
                    },
                  ]}
                >
                  {collectionData.name}
                </Text>
              </TouchableOpacity>
            ))}

            {hasMoreThanThreeCollections && (
              <TouchableOpacity
                ref={categoriesButton}
                style={[
                  styles.collectionChip,
                  { backgroundColor: currentTheme.cardBackground },
                  { borderColor: currentTheme.borderColor },
                ]}
                onPress={() => setShowAllCollectionsModal(true)}
                accessibilityRole="button"
                accessibilityLabel={t('screen_library_select_category_modal_title')}
              >
                <Icon
                  name="more-horiz"
                  size={18}
                  color={currentTheme.textColor}
                />
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );

  const renderFooter = () => {
    if (loadingMore) {
      return (
        <View style={styles.footerLoader}>
          <ActivityIndicator size="small" color={currentTheme.primaryColor} />
          <Text
            style={[
              styles.footerText,
              { color: currentTheme.secondaryTextColor },
            ]}
          >
            {t('screen_library_loading_more')}
          </Text>
        </View>
      );
    }

    if (!hasMore && works.length > 0) {
      return (
        <View style={styles.footerLoader}>
          <Text
            style={[
              styles.footerText,
              { color: currentTheme.placeholderColor },
            ]}
          >
            {t('screen_library_end')}
          </Text>
        </View>
      );
    }

    return null;
  };

  const renderEmpty = () => {
    if (filterLoading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={currentTheme.primaryColor} />
        </View>
      );
    }

    return (
      <View style={styles.emptyContainer}>
        <Icon
          name="library-books"
          size={64}
          color={currentTheme.placeholderColor}
        />
        <Text style={[styles.emptyTitle, { color: currentTheme.textColor }]}>
          {isSearching
            ? t('screen_library_no_result')
            : t('screen_library_empty')}
        </Text>
        <Text
          style={[styles.emptyText, { color: currentTheme.secondaryTextColor }]}
        >
          {isSearching
            ? t('screen_library_no_result_sub', { search_term: searchTerm })
            : t('screen_library_empty_sub')}
        </Text>
        {!isSearching && (
          <TouchableOpacity
            style={[
              styles.addFirstButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={handleGoToBrowse}
            accessibilityRole="button"
          >
            <Text style={[styles.addFirstButtonText, { color: currentTheme.onAccent }]}>
              {t('screen_library_browse_works_button')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderItem = ({ item, cardWidth }) => (
    <BookCard
      cardWidth={cardWidth}
      book={formatWork(item)}
      reading={item.reading}
      viewMode={viewMode}
      theme={currentTheme}
      setScreens={setScreens}
      screens={screens}
      libraryDAO={libraryDAO}
      workDAO={workDAO}
      isInLibrary={true}
      settingsDAO={settingsDAO}
      historyDAO={historyDAO}
      progressDAO={progressDAO}
      kudoHistoryDAO={kudoHistoryDAO}
      openTagSearch={openTagSearch}
      jsonSettings={jsonSettings}
      chapterDAO={chapterDAO}
    />
  );

  const renderSortOptions = () => (
    <>
      <Text
        style={[styles.sortModalTitle, { color: currentTheme.textColor }]}
        accessibilityRole="header"
      >
        {t('screen_library_sort_menu_title')}
      </Text>
      {[
        { key: 'lastRead', label: t('screen_library_sort_selector_read') },
        {
          key: 'alphabetical',
          label: t('screen_library_sort_selector_alphabetical'),
        },
        { key: 'dateAdded', label: t('screen_library_sort_selector_date') },
      ].map(option => (
        <TouchableOpacity
          key={option.key}
          style={[
            styles.sortOption,
            {
              backgroundColor:
                sortType === option.key
                  ? currentTheme.primaryColor + '20'
                  : 'transparent',
            },
          ]}
          onPress={() => handleSortChange(option.key)}
          accessibilityRole="radio"
          accessibilityState={{ checked: sortType === option.key }}
        >
          <Text
            style={[
              styles.sortOptionText,
              {
                color:
                  sortType === option.key
                    ? currentTheme.primaryColor
                    : currentTheme.textColor,
              },
            ]}
          >
            {option.label}
          </Text>
          {sortType === option.key && (
            <Icon
              name="check"
              size={20}
              color={currentTheme.primaryColor}
            />
          )}
        </TouchableOpacity>
      ))}
    </>
  );

  const renderSortModal = () => IS_TABLET ? (
    <Popover
      visible={showSortModal}
      onClose={() => setShowSortModal(false)}
      anchorRef={sortButton}
      width={260}
      theme={currentTheme}
    >
      <View style={styles.sortPopover}>{renderSortOptions()}</View>
    </Popover>
  ) : (
    <Modal
      transparent={true}
      visible={showSortModal}
      onRequestClose={() => setShowSortModal(false)}
    >
      <TouchableOpacity
        style={styles.modalOverlay}
        activeOpacity={1}
        onPress={() => setShowSortModal(false)}
        accessible={false}
        importantForAccessibility="no"
      >
        <View
          onAccessibilityEscape={() => setShowSortModal(false)}
          style={[
            styles.sortModal,
            {
              backgroundColor: currentTheme.cardBackground,
              borderColor: currentTheme.borderColor,
            },
          ]}
        >
          {renderSortOptions()}
        </View>
      </TouchableOpacity>
    </Modal>
  );

  if (loading) {
    return (
      <View
        key={textScale}
        style={[
          styles.centerContainer,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <ActivityIndicator size="large" color={currentTheme.primaryColor} />
        <Text style={[styles.loadingText, { color: currentTheme.textColor }]}>
          {t('screen_library_loading')}
        </Text>
      </View>
    );
  }

  if (error) {
    const { text, detail } = errorText(error, t);
    return (
      <View
        key={textScale}
        style={[
          styles.centerContainer,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View
          style={[
            styles.errorContainer,
            {
              backgroundColor: currentTheme.cardBackground,
              borderColor: currentTheme.borderColor,
            },
          ]}
        >
          <Text style={[styles.errorTitle, { color: currentTheme.textColor }]}>
            {t('screen_library_loading_failed')}
          </Text>
          <Text
            style={[
              styles.errorMessage,
              { color: currentTheme.secondaryTextColor },
              IS_TABLET && styles.errorMessageTablet,
            ]}
          >
            {text}
          </Text>
          {detail ? (
            <Text
              style={[
                styles.errorDetail,
                { color: currentTheme.secondaryTextColor },
                IS_TABLET && styles.errorMessageTablet,
              ]}
            >
              {detail}
            </Text>
          ) : null}
          <TouchableOpacity
            style={[
              styles.retryButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={() => loadWorks(true)}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: currentTheme.backgroundColor }}>
      <WorkList
        theme={currentTheme}
        data={works}
        renderItem={renderItem}
        keyExtractor={(item) => item.work.id}
        contentContainerStyle={[styles.contentContainer, kind !== 'bar' && styles.withoutBar]}
        // Not as a component: a new one with every width would lose the place of the categories.
        ListHeaderComponent={renderHeader()}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={renderEmpty}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.1}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
        scrollEventThrottle={0}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[currentTheme.primaryColor]}
            tintColor={currentTheme.primaryColor}
          />
        }
      />

      {renderSortModal()}

      <CategorySelectionModal
        visible={showAllCollectionsModal}
        categories={allCollections}
        onSelect={handleCollectionSelect}
        onCancel={() => setShowAllCollectionsModal(false)}
        anchorRef={categoriesButton}
        theme={currentTheme}
        title={t("screen_library_select_category_modal_title")}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  contentContainer: {
    padding: 16,
    paddingBottom: 150,
  },
  // No bar lies over the end of the list.
  withoutBar: {
    paddingBottom: 48,
  },
  headerContainer: {
    marginBottom: 20,
  },
  // The sort button moves under the title where both do not fit on one line.
  titleContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 26,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 14,
    marginBottom: 16,
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.controlInner,
    borderWidth: hairline,
    gap: 6,
  },
  sortButtonText: {
    fontSize: 14,
    fontWeight: '500',
  },
  collectionsContainer: {
    marginBottom: 8,
  },
  collectionsScroll: {
    flexDirection: 'row',
  },
  collectionChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
    marginRight: 8,
    borderWidth: hairline,
  },
  collectionChipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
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
  },
  errorMessage: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 16,
  },
  errorDetail: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 16,
  },
  errorMessageTablet: {
    maxWidth: 480,
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.controlInner,
  },
  retryButtonText: {
    fontWeight: '600',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 24,
  },
  addFirstButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: radius.controlInner,
  },
  addFirstButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    marginBottom: 20,
  },
  footerText: {
    marginLeft: 10,
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sortModal: {
    width: '80%',
    maxWidth: 300,
    borderRadius: radius.surface,
    padding: 20,
    borderWidth: hairline,
    ...dialogShadow,
  },
  sortModalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
  },
  sortPopover: {
    padding: 16,
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.inset,
    marginBottom: 8,
  },
  sortOptionText: {
    fontSize: 16,
  },
});

export default LibraryScreen;
