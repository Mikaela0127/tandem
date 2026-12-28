import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  DeviceEventEmitter,
  Dimensions,
  Keyboard,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { fetchFilteredWorks } from '../web/browse/fetchWorks';
import { fetchTagWorks } from '../web/browse/fetchTagsWorks';
import BookCard from '../components/Library/BookCard';
import WorkList from '../components/Library/WorkList';
import SearchConditions from '../components/Library/SearchConditions';
import AdvancedSearchScreen from './advancedSearch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getJsonSettings } from '../storage/jsonSettings';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { listedBook } from '../utils/workFacts';
import { hairline, radius } from '../utils/tokens';
import { useIsFocused } from '@react-navigation/native';
import { useBack } from '../utils/useBack';
import { focusByKeys, useEscape } from '../utils/keyCommands';
import { IS_ANDROID_TABLET, IS_TABLET } from '../utils/tablet';
import { usePageSides, useWideLayout } from '../utils/wideLayout';
import { useTextScale } from '../utils/windowSize';
import { searchesFor, toSearch } from '../utils/searchForm';
import { conditionsOf } from '../utils/searchConditions';
import {
  clearSearch,
  removeCondition,
  restoreSearch,
  takeFirstPage,
  useSearch,
} from '../utils/currentSearch';
import { hiddenFromScreenReader } from '../utils/accessibility';
import { forLog } from '../web/hideFromLog';

// Out of sight whichever way the phone is held: it may be turned while the panel is closed.
const belowScreen = () => {
  const { width, height } = Dimensions.get('window');
  if (!IS_TABLET) return Math.max(width, height);
  // A tablet window can also grow meanwhile, up to the whole screen.
  const screen = Dimensions.get('screen');
  return Math.max(width, height, screen.width, screen.height);
};

const FilterIcon = ({ color, size }) => (
  <Icon name={'filter-list'} style={{ color: color }} size={size} />
);

const ClearIcon = ({ color, size }) => (
  <Icon name={'close'} style={{ color: color }} size={size} />
);

const BrowseScreen = ({
  currentTheme,
  viewMode = 'med',
  setScreens,
  screens,
  libraryDAO,
  workDAO,
  settingsDAO,
  historyDAO,
  progressDAO,
  kudoHistoryDAO,
  openTagSearch,
  chapterDAO,
  onSearchPanel,
}) => {
  const insets = useSafeAreaInsets();

  const { t } = useTranslation();

  const [works, setWorks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  // The next page did not come: the list waits for the reader, not to ask AO3 again and again.
  const [moreError, setMoreError] = useState(null);

  const [searchMounted, setSearchMounted] = useState(true); // mount once, never unmount
  // Beside the results where the window has room for both: always open then.
  const { filterPanel } = useWideLayout();
  const beside = filterPanel > 0;
  const slideAnim = useRef(
    new Animated.Value(beside ? 0 : belowScreen()),
  ).current;

  // Set when the slide ends: before it, two renders of the whole screen would delay it.
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    onSearchPanel(searchOpen);
    return () => onSearchPanel(false);
  }, [searchOpen, onSearchPanel]);

  // The window was turned or resized: the panel goes to its place without a slide.
  const wasBeside = useRef(beside);
  const openedByHand = useRef(false);
  // Whether a field of the form has the keyboard.
  const typing = useRef(false);
  useLayoutEffect(() => {
    if (wasBeside.current === beside) return;
    wasBeside.current = beside;
    slideAnim.stopAnimation();
    // A form in use stays on show, over the results where it has no room beside them. On
    // Android a field keeps the focus when Back puts the keyboard away. With a hardware keyboard
    // there is none on the screen.
    const keyboard = IS_ANDROID_TABLET ? Keyboard.isVisible() || focusByKeys() : true;
    const inUse =
      openedByHand.current || (typing.current && keyboard && !!TextInput.State.currentlyFocusedInput());
    slideAnim.setValue(beside || inUse ? 0 : belowScreen());
    setSearchOpen(!beside && inUse);
  }, [beside, slideAnim]);

  const openSearch = () => {
    if (beside) return;
    openedByHand.current = true;
    setSearchMounted(true);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 260,
      useNativeDriver: true,
    }).start(({ finished }) => finished && setSearchOpen(true));
  };

  const focused = useIsFocused();
  // On a tablet the sidebar beside the open form can open too, and then Back is for it.
  useBack(() => closeSearch(), IS_ANDROID_TABLET && focused && searchOpen && !beside);
  useEffect(() => {
    if (IS_ANDROID_TABLET) return undefined;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        // Not under a page that a link or a notification opened.
        if (focused && !beside && searchMounted && slideAnim._value === 0) {
          closeSearch();
          return true;
        }
        return false;
      },
    );

    return () => subscription.remove();
  }, [focused, beside, searchMounted, slideAnim, closeSearch]);

  const closeSearch = () => {
    Keyboard.dismiss();
    openedByHand.current = false;
    if (beside) return;
    Animated.timing(slideAnim, {
      toValue: belowScreen(),
      duration: 220,
      useNativeDriver: true,
    }).start(({ finished }) => finished && setSearchOpen(false));
  };
  useEscape(closeSearch, { active: focused && searchOpen && !beside });

  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);

  // The search on show: the list and everything that says what is in it come from its form.
  const { form, number, waiting, ready } = useSearch();
  // A search begun on a page over this one, by a tag of a work: its works are to be seen, not the
  // form that was open here.
  const wasOver = useRef({ number, focused });
  useEffect(() => {
    const before = wasOver.current;
    wasOver.current = { number, focused };
    if (number !== before.number && !before.focused && searchOpen) closeSearch();
  });

  const [jsonSettings, setJsonSettings] = useState();

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('doubleTap', id => {
      openSearch();
    });

    return () => {
      subscription.remove();
    };
  }, [openSearch]);

  const latestLoad = useRef(0);
  const loadWorks = useCallback(
    async (reset = false) => {
      if (!reset && (loadingMore || !hasMore)) return;

      // A search that a later one has replaced shows nothing any more.
      latestLoad.current += 1;
      const mine = latestLoad.current;

      try {
        if (reset) {
          setLoading(true);
          setCurrentPage(1);
          setWorks([]);
          setHasMore(true);
        } else {
          setLoadingMore(true);
        }

        setError(null);
        setMoreError(null);

        const pageToLoad = reset ? 1 : currentPage + 1;
        const { tagName, filters } = toSearch(form, pageToLoad);

        const result =
          (reset && takeFirstPage()) ||
          (tagName
            ? await fetchTagWorks(tagName, filters, pageToLoad)
            : await fetchFilteredWorks(filters, pageToLoad));
        const settings = await getJsonSettings();
        if (mine !== latestLoad.current) return;
        const newWorks = result.works || [];

        setJsonSettings(settings);

        if (reset) {
          setWorks(newWorks);
        } else {
          setWorks(prevWorks => {
            const existingIds = new Set(prevWorks.map(w => w.id));
            const uniqueNewWorks = newWorks.filter(w => !existingIds.has(w.id));
            return [...prevWorks, ...uniqueNewWorks];
          });
        }

        setCurrentPage(pageToLoad);

        if (!result.hasMore) setHasMore(false);
      } catch (err) {
        console.error('Error loading worksScreen:', forLog(err));
        if (mine !== latestLoad.current) return;
        if (reset) {
          setError(err);
        } else {
          setMoreError(err);
        }
      } finally {
        if (mine === latestLoad.current) {
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [form, currentPage, hasMore, loadingMore],
  );

  useEffect(() => {
    restoreSearch();
  }, []);
  useEffect(() => {
    if (ready && !waiting) loadWorks(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each search
  }, [number, ready]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    // After a condition was taken away the search comes by itself.
    if (!waiting) loadWorks(true);
  }, [loadWorks, waiting]);

  const handleLoadMore = useCallback(() => {
    // Not of a list that is about to be another one.
    if (waiting) return;

    if (!loading && !loadingMore && !moreError && hasMore && works.length > 0) {
      loadWorks(false);
    }
  }, [waiting, loading, loadingMore, moreError, hasMore, works.length, loadWorks]);

  const handleClearFilters = () => {
    Alert.alert(
      t('screen_browse_clear_filters_title'),
      t('screen_browse_clear_filters_message'),
      [
        { text: t('general_cancel'), style: 'cancel' },
        {
          text: t('component_book_details_modal_clear'),
          onPress: clearSearch,
        },
      ],
      { cancelable: true },
    );
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      <View>
        <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('screen_browse_title')}
        </Text>
        <Text
          style={[styles.subtitle, { color: currentTheme.placeholderColor }]}
        >
          {t('screen_browse_subtitle', { count: works.length })}
        </Text>
      </View>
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
            {t('screen_browse_loading_more')}
          </Text>
        </View>
      );
    }

    if (moreError) {
      return (
        <View style={[styles.footerLoader, styles.footerError]}>
          <Text style={[styles.errorMessage, { color: currentTheme.secondaryTextColor }]}>
            {`${t('screen_browse_error')}\n${ownWords(moreError)}`.trim()}
          </Text>
          <TouchableOpacity
            style={[styles.retryButton, { backgroundColor: currentTheme.accentFill }]}
            onPress={() => waiting || loadWorks(false)}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
          </TouchableOpacity>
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
            {t('screen_browse_end')}
          </Text>
        </View>
      );
    }

    return null;
  };

  const renderItem = useCallback(
    ({ item, cardWidth }) => (
      <BookCard
        cardWidth={cardWidth}
        book={listedBook(item, t)}
        viewMode={viewMode}
        theme={currentTheme}
        onUpdate={() => {}}
        setScreens={setScreens}
        screens={screens}
        libraryDAO={libraryDAO}
        workDAO={workDAO}
        settingsDAO={settingsDAO}
        historyDAO={historyDAO}
        progressDAO={progressDAO}
        kudoHistoryDAO={kudoHistoryDAO}
        openTagSearch={openTagSearch}
        jsonSettings={jsonSettings}
        chapterDAO={chapterDAO}
      />
    ),
    [viewMode, currentTheme, jsonSettings, t],
  );

  const textScale = useTextScale();
  const sides = usePageSides(filterPanel);
  const conditions = conditionsOf(form, t);
  const renderLoading = () => {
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
          {t('screen_browse_loading')}
        </Text>
      </View>
    );
  };

  // The network's own errors are in English, with the whole address of the search.
  const ownWords = failure => (failure.message === t('ao3_page_unknown') ? failure.message : '');

  const rennderError = () => {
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
            {t('screen_browse_error')}
          </Text>
          {ownWords(error) ? (
            <Text
              style={[
                styles.errorMessage,
                { color: currentTheme.secondaryTextColor },
                IS_TABLET && styles.errorMessageTablet,
              ]}
            >
              {ownWords(error)}
            </Text>
          ) : null}
          <TouchableOpacity
            style={[
              styles.retryButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={() => waiting || loadWorks(true)}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: currentTheme.backgroundColor }}>
      {/* Not collapsable: a view that is dropped and put back would rebuild the list. */}
      <View
        style={[styles.page, beside && { marginRight: filterPanel }]}
        collapsable={false}
        {...hiddenFromScreenReader(searchOpen)}
      >
        {conditions.length > 0 && (
          <SearchConditions
            key={`conditions ${textScale}`}
            conditions={conditions}
            onRemove={removeCondition}
            onMore={beside ? undefined : openSearch}
            sides={sides}
            theme={currentTheme}
          />
        )}
        {loading ? (
          renderLoading()
        ) : error ? (
          rennderError()
        ) : (
          <WorkList
            theme={currentTheme}
            besideWidth={filterPanel}
            data={works}
            renderItem={renderItem}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.contentContainer}
            ListHeaderComponent={renderHeader()}
            ListFooterComponent={renderFooter}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.5}
            initialNumToRender={3}
            maxToRenderPerBatch={5}
            removeClippedSubviews={true}
            updateCellsBatchingPeriod={50}
            windowSize={5}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                colors={[currentTheme.primaryColor]}
                tintColor={currentTheme.primaryColor}
              />
            }
          />
        )}

        {/* Filter FAB */}
        {!beside && (
          <TouchableOpacity
            style={[
              styles.fab,
              {
                backgroundColor: currentTheme.accentFill,
                bottom: 100 + insets.bottom,
              },
            ]}
            onPress={() => openSearch()}
            accessibilityRole="button"
            accessibilityLabel={t('screen_advancedSearch_title')}
          >
            <FilterIcon color={currentTheme.onAccent} size={24} />
          </TouchableOpacity>
        )}

        {/* Clear Filters FAB */}
        {searchesFor(form) && (
          <TouchableOpacity
            style={[
              styles.clearFab,
              {
                backgroundColor: currentTheme.warningBackground,
                borderColor: currentTheme.warningTextColor,
                bottom: (beside ? 100 : 170) + insets.bottom,
              },
            ]}
            onPress={handleClearFilters}
            accessibilityRole="button"
            accessibilityLabel={t('component_history_header_clear_filter')}
          >
            <ClearIcon color={currentTheme.warningTextColor} size={20} />
          </TouchableOpacity>
        )}
      </View>

      {searchMounted && (
        <Animated.View
          {...hiddenFromScreenReader(!searchOpen && !beside)}
          onAccessibilityEscape={closeSearch}
          onFocus={() => (typing.current = true)}
          onBlur={() => (typing.current = false)}
          style={[
            StyleSheet.absoluteFill,
            // Over the full width: the page around it keeps clear of a camera at the side.
            { left: -insets.left, right: -insets.right },
            { transform: [{ translateY: slideAnim }], zIndex: 100 },
            // Under the bottom navigation, which stays in reach.
            beside && [
              styles.panelBeside,
              { width: filterPanel + insets.right, borderLeftColor: currentTheme.borderColor },
            ],
          ]}
        >
          <AdvancedSearchScreen
            currentTheme={currentTheme}
            onClose={beside ? undefined : closeSearch}
            onSearch={closeSearch}
            open={searchOpen || beside}
          />
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  // The works stand in the middle, the form at the right.
  panelBeside: { left: undefined, borderLeftWidth: hairline, zIndex: 0 },
  contentContainer: {
    padding: 16,
    paddingBottom: 150,
  },
  headerContainer: {
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 16,
    marginTop: 4,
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
    marginBottom: 8,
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
  emptyText: {
    fontSize: 16,
    textAlign: 'center',
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    marginBottom: 20,
  },
  footerError: {
    flexDirection: 'column',
    paddingHorizontal: 20,
  },
  footerText: {
    marginLeft: 10,
    fontSize: 14,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 100,
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearFab: {
    position: 'absolute',
    right: 20,
    bottom: 170,
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    borderWidth: hairline,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default BrowseScreen;
