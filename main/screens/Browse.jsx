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
import { checkTagCanonical } from '../web/other/tagUtils';
import BookCard from '../components/Library/BookCard';
import WorkList from '../components/Library/WorkList';
import AdvancedSearchScreen from './advancedSearch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getJsonSettings } from '../storage/jsonSettings';
import { getAllPresets, getTempPreset, setTempPreset } from '../storage/jsonSearches';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../utils/dates';
import { hairline, radius } from '../utils/tokens';
import { useIsFocused } from '@react-navigation/native';
import { useBack } from '../utils/useBack';
import { focusByKeys, useEscape } from '../utils/keyCommands';
import { IS_ANDROID_TABLET, IS_TABLET } from '../utils/tablet';
import { useWideLayout } from '../utils/wideLayout';
import { useTextScale } from '../utils/windowSize';
import { NO_FILTERS, searchesFor } from '../utils/searchForm';
import { hiddenFromScreenReader } from '../utils/accessibility';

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
  selectedTag,
  setSelectedTag,
  chapterDAO,
  selectedPreset,
  setSelectedPreset,
  applyTempPreset,
  setApplyTempPreset,
  onSearchPanel,
}) => {
  const insets = useSafeAreaInsets();

  const { t } = useTranslation();

  const [works, setWorks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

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
        if (!beside && searchMounted && slideAnim._value === 0) {
          closeSearch();
          return true;
        }
        return false;
      },
    );

    return () => subscription.remove();
  }, [beside, searchMounted, slideAnim, closeSearch]);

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

  const [appliedFilters, setAppliedFilters] = useState({});
  const [hasFilters, setHasFilters] = useState(false);

  const [tagMode, setTagMode] = useState({ active: false, tagName: null });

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
      const isTagMode = tagMode.active && tagMode.tagName;
      if (!reset && !isTagMode && Object.keys(appliedFilters).length === 0)
        return;

      if (loadingMore && !reset) return;
      if (!reset && !hasMore) return;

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

        const pageToLoad = reset ? 1 : currentPage + 1;

        const result = isTagMode
          ? await fetchTagWorks(tagMode.tagName, appliedFilters, pageToLoad)
          : await fetchFilteredWorks(appliedFilters, pageToLoad);
        if (mine !== latestLoad.current) return;
        const newWorks = result.works || [];

        console.log(result);

        const isLastPage = newWorks.length < 20;

        setJsonSettings(await getJsonSettings());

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

        if (!isTagMode && Object.keys(appliedFilters).length === 0) {
          setHasMore(false);
        } else if (isLastPage) {
          setHasMore(false);
        }
      } catch (err) {
        console.error('Error loading worksScreen:', err);
        if (mine !== latestLoad.current) return;
        if (reset) {
          setError({
            message: err.message || t('screen_browse_error'),
            status: err.response?.status || 'Unknown',
            statusText: err.response?.statusText || 'Network Error',
          });
        } else {
          setHasMore(false);
        }
      } finally {
        if (mine === latestLoad.current) {
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [tagMode, appliedFilters, currentPage, hasMore, loadingMore],
  );

  // A tablet shows the form beside the results, and the form keeps the last search: the
  // page starts with that search too, not with works the form says nothing about.
  const [restoring, setRestoring] = useState(IS_TABLET);
  // Something else to show by now: it wins over the last search.
  const chosen = useRef(false);
  chosen.current =
    !!applyTempPreset ||
    selectedPreset != null ||
    selectedTag != null ||
    tagMode.active ||
    Object.keys(appliedFilters).length > 0;
  useEffect(() => {
    if (!restoring) return undefined;
    if (chosen.current) {
      // A preset is still to be read: until then there is nothing to search for.
      if (selectedPreset == null) setRestoring(false);
      return undefined;
    }
    let live = true;
    getTempPreset()
      .catch(() => null)
      .then(last => {
        if (!live) return;
        if (!chosen.current && searchesFor(last?.preset)) setApplyTempPreset(Date.now());
        setRestoring(false);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens
  }, []);

  useEffect(() => {
    if (applyTempPreset || restoring) return;
    loadWorks(true);
  }, [tagMode, appliedFilters, applyTempPreset, restoring]);

  // Handle preset selection
  useEffect(() => {
    if (selectedPreset == null) return;

    console.log('Applying preset:', selectedPreset);

    const applyPreset = async () => {
      try {
        const presets = await getAllPresets();
        const found = presets.find(p => p.name === selectedPreset);
        if (!found) {
          console.warn('Preset not found:', selectedPreset);
          return;
        }

        const p = found.preset;
        const itemsToString = items =>
          Array.isArray(items)
            ? items
                .map(item =>
                  typeof item === 'string'
                    ? item.trim()
                    : (item?.name ?? '').toString().trim(),
                )
                .filter(Boolean)
                .join(',')
            : '';

        const filters = {};
        if (p.anyField) filters['work_search[query]'] = p.anyField;
        if (p.title) filters['work_search[title]'] = p.title;
        if (p.creator) filters['work_search[creators]'] = p.creator;
        if (p.date) filters['work_search[revised_at]'] = p.date;
        if (p.completionStatus)
          filters['work_search[complete]'] = p.completionStatus;
        if (p.crossoverStatus)
          filters['work_search[crossover]'] = p.crossoverStatus;
        if (p.singleChapter) filters['work_search[single_chapter]'] = '1';
        if (p.wordCount) filters['work_search[word_count]'] = p.wordCount;
        if (p.language) filters['work_search[language_id]'] = p.language;
        if (p.fandoms?.length)
          filters['work_search[fandom_names]'] = itemsToString(p.fandoms);
        if (p.rating) filters['work_search[rating_ids]'] = p.rating;
        if (p.warnings?.length)
          filters['work_search[archive_warning_ids][]'] = p.warnings;
        if (p.categories?.length)
          filters['work_search[category_ids][]'] = p.categories;
        if (p.characters?.length)
          filters['work_search[character_names]'] = itemsToString(p.characters);
        if (p.relationships?.length)
          filters['work_search[relationship_names]'] = itemsToString(
            p.relationships,
          );
        if (p.additionalTags?.length)
          filters['work_search[freeform_names]'] = itemsToString(
            p.additionalTags,
          );
        if (p.hits) filters['work_search[hits]'] = p.hits;
        if (p.kudos) filters['work_search[kudos_count]'] = p.kudos;
        if (p.comments) filters['work_search[comments_count]'] = p.comments;
        if (p.bookmarks) filters['work_search[bookmarks_count]'] = p.bookmarks;
        filters['work_search[sort_column]'] = p.sortBy || 'revised_at';
        filters['work_search[sort_direction]'] = p.sortDirection || 'desc';

        console.log('Setting filters from preset:', filters);
        // For the form, which may be on show beside the results.
        if (IS_TABLET) await setTempPreset({ timestamp: Date.now(), preset: p });
        setAppliedFilters(filters);
        setHasFilters(true);
      } catch (err) {
        console.error('Error applying preset:', err);
        setError({
          message: t('screen_browse_preset_failed', { error: err.message }),
          status: 'Error',
          statusText: 'Preset Error',
        });
      } finally {
        setRestoring(false);
        setTimeout(() => {
          setSelectedPreset(null);
        }, 0);
      }
    };

    applyPreset();
  }, [selectedPreset, setSelectedPreset]);

  useEffect(() => {
    if (!applyTempPreset) return;

    const runTempSearch = async () => {
      try {
        const temp = await getTempPreset();
        const preset = temp?.preset;
        if (!preset) {
          setApplyTempPreset(0);
          return;
        }

        const itemsToString = items => items.map(item => item.name).join(',');

        const filters = {};

        if (preset.anyField) filters['work_search[query]'] = preset.anyField;
        if (preset.title) filters['work_search[title]'] = preset.title;
        if (preset.creator) filters['work_search[creators]'] = preset.creator;
        if (preset.date) filters['work_search[revised_at]'] = preset.date;
        if (preset.completionStatus)
          filters['work_search[complete]'] = preset.completionStatus;
        if (preset.crossoverStatus)
          filters['work_search[crossover]'] = preset.crossoverStatus;
        if (preset.singleChapter) filters['work_search[single_chapter]'] = '1';
        if (preset.wordCount)
          filters['work_search[word_count]'] = preset.wordCount;
        if (preset.language)
          filters['work_search[language_id]'] = preset.language;

        if (preset.fandoms?.length)
          filters['work_search[fandom_names]'] = itemsToString(preset.fandoms);
        if (preset.rating) filters['work_search[rating_ids]'] = preset.rating;
        if (preset.warnings?.length)
          filters['work_search[archive_warning_ids][]'] = preset.warnings;
        if (preset.categories?.length)
          filters['work_search[category_ids][]'] = preset.categories;
        if (preset.characters?.length)
          filters['work_search[character_names]'] = itemsToString(
            preset.characters,
          );
        if (preset.relationships?.length)
          filters['work_search[relationship_names]'] = itemsToString(
            preset.relationships,
          );
        if (preset.additionalTags?.length)
          filters['work_search[freeform_names]'] = itemsToString(
            preset.additionalTags,
          );

        const allExcluded = [
          ...(preset.excludedFandoms || []),
          ...(preset.excludedCharacters || []),
          ...(preset.excludedRelationships || []),
          ...(preset.excludedAdditionalTags || []),
          ...(preset.excludedRatings || []).map(name => ({ name })),
          ...(preset.excludedWarnings || []).map(name => ({ name })),
        ];
        if (allExcluded.length > 0) {
          filters['work_search[excluded_tag_names]'] =
            itemsToString(allExcluded);
        }

        if (preset.hits) filters['work_search[hits]'] = preset.hits;
        if (preset.kudos) filters['work_search[kudos_count]'] = preset.kudos;
        if (preset.comments)
          filters['work_search[comments_count]'] = preset.comments;
        if (preset.bookmarks)
          filters['work_search[bookmarks_count]'] = preset.bookmarks;

        filters['work_search[sort_column]'] = preset.sortBy || 'revised_at';
        filters['work_search[sort_direction]'] = preset.sortDirection || 'desc';

        if (preset.canonicalTagName) {
          setTagMode({ active: true, tagName: preset.canonicalTagName });
        } else {
          setTagMode({ active: false, tagName: null });
        }

        setAppliedFilters(filters);
        setHasFilters(
          Object.keys(filters).length > 0 || !!preset.canonicalTagName,
        );
      } catch (err) {
        console.error('BrowseScreen temp preset apply failed:', err);
      } finally {
        setApplyTempPreset(0);
      }
    };

    runTempSearch();
  }, [applyTempPreset, setApplyTempPreset]);;

  useEffect(() => {
    if (selectedTag == null) return;

    const resolveTag = async () => {
      setLoading(true);
      try {
        const info = await checkTagCanonical(selectedTag);
        if (info.isCanonical) {
          setTagMode({ active: true, tagName: selectedTag });
          setAppliedFilters({});
          setHasFilters(true);
        } else {
          setTagMode({ active: false, tagName: null });
          setAppliedFilters({ 'work_search[freeform_names]': selectedTag });
          setHasFilters(true);
        }
      } catch (err) {
        console.warn(
          'checkTagCanonical failed, falling back to generic search:',
          err,
        );
        setTagMode({ active: false, tagName: null });
        setAppliedFilters({ 'work_search[freeform_names]': selectedTag });
        setHasFilters(true);
      } finally {
        setSelectedTag(null);
      }
    };

    resolveTag();
  }, [selectedTag, setSelectedTag]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadWorks(true);
  }, [loadWorks]);

  const handleLoadMore = useCallback(() => {
    if (!tagMode.active && Object.keys(appliedFilters).length === 0) return;

    if (!loading && !loadingMore && hasMore && works.length > 0) {
      loadWorks(false);
    }
  }, [
    tagMode,
    loading,
    loadingMore,
    hasMore,
    works.length,
    loadWorks,
    appliedFilters,
  ]);

  const handleSearchFilters = (filters, canonicalTagName) => {
    if (canonicalTagName) {
      setTagMode({ active: true, tagName: canonicalTagName });
    } else {
      setTagMode({ active: false, tagName: null });
    }
    setAppliedFilters(filters);
    setHasFilters(Object.keys(filters).length > 0 || !!canonicalTagName);
    closeSearch();
  };

  const handleClearFilters = () => {
    Alert.alert(
      t('screen_browse_clear_filters_title'),
      t('screen_browse_clear_filters_message'),
      [
        { text: t('general_cancel'), style: 'cancel' },
        {
          text: t('component_book_details_modal_clear'),
          onPress: async () => {
            // First, for the form that may be on show beside the results.
            if (IS_TABLET) await setTempPreset({ timestamp: Date.now(), preset: NO_FILTERS });
            setTagMode({ active: false, tagName: null });
            setAppliedFilters({});
            setHasFilters(false);
          },
        },
      ],
      { cancelable: true },
    );
  };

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
      descriptionHTML: work.descriptionHTML,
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
    };
  };

  const getFilterSummary = () => {
    if (!hasFilters) return '';
    const filterCount = Object.keys(appliedFilters).length;
    return t('screen_browse_filter_summary', { count: filterCount });
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      <View>
        <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('screen_browse_title')}
        </Text>
        <View style={styles.subtitleContainer}>
          <Text
            style={[styles.subtitle, { color: currentTheme.placeholderColor }]}
          >
            {t('screen_browse_subtitle', { count: works.length })}
          </Text>
          {hasFilters && (
            <Text
              style={[
                styles.filterStatus,
                { color: currentTheme.primaryColor },
              ]}
            >
              • {getFilterSummary()}
            </Text>
          )}
        </View>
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

    if (!hasMore && works.length > 0 && hasFilters) {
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
        book={formatWork(item)}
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
    [viewMode, currentTheme, jsonSettings],
  );

  const textScale = useTextScale();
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
          <Text
            style={[
              styles.errorMessage,
              { color: currentTheme.secondaryTextColor },
              IS_TABLET && styles.errorMessageTablet,
            ]}
          >
            {error.message}
          </Text>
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
  };

  return (
    <View style={{ flex: 1, backgroundColor: currentTheme.backgroundColor }}>
      {/* Not collapsable: a view that is dropped and put back would rebuild the list. */}
      <View
        style={[styles.page, beside && { marginRight: filterPanel }]}
        collapsable={false}
        {...hiddenFromScreenReader(searchOpen)}
      >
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
        {hasFilters && (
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
            onSearch={handleSearchFilters}
            savedFilters={appliedFilters}
            tagMode={tagMode}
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
  subtitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  subtitle: {
    fontSize: 16,
  },
  filterStatus: {
    fontSize: 14,
    marginLeft: 8,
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
