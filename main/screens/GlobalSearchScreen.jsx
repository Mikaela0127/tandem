import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useEffect, useRef, useState } from 'react';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import autoComplete from '../web/browse/autoComplete';
import { fetchFilteredWorks } from '../web/browse/fetchWorks';
import SmallBookCard from '../components/common/SmallBookCard';
import Toast from 'react-native-toast-message';
import { RateLimitedError } from '../web/ao3Pace';
import { noticeUnlessShown } from '../web/pauseNotice';
import { searchJsonPreset } from '../storage/jsonSearches';
import { loadCategories } from '../storage/categories';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useLibraryRefresh } from '../components/Library/useLibraryRefresh';
import { TagText, useTagTranslations } from './translation/tagTranslation';
import { hairline, radius } from '../utils/tokens';
import { IS_TABLET } from '../utils/tablet';
import { useTextScale } from '../utils/windowSize';
import { CARD_GAP, PAGE_PADDING, usePageSides, useWideLayout } from '../utils/wideLayout';

// How long the tags of any kind stand alone before AO3 is asked for each kind.
const KINDS_AFTER_MS = 1000;

const SECTION_META = {
  categories: { icon: 'bookmark-box-multiple-outline' },
  presets: { icon: 'layers-search' },
  library: { icon: 'bookmark-outline' },
  works: { icon: 'book-outline' },
  all_tags: { icon: 'tag-outline' },
  fandoms: { icon: 'television-play' },
  relationships: { icon: 'heart-outline' },
  characters: { icon: 'account-outline' },
  freeform: { icon: 'text-box-outline' },
};

function SearchItem({ value, onPress, currentTheme, translation }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.item,
        {
          backgroundColor: currentTheme.cardBackground,
          borderColor: currentTheme.borderColor,
        },
      ]}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <Icon
        name="pound"
        size={13}
        color={currentTheme.primaryColor}
        style={styles.itemIcon}
      />
      <TagText
        tag={value.name}
        translation={translation}
        style={[styles.itemText, { color: currentTheme.textColor }]}
        numberOfLines={1}
      />
      <Icon
        name="chevron-right"
        size={16}
        color={currentTheme.iconColor}
      />
    </TouchableOpacity>
  );
}

function PresetItem({ value, onPress, currentTheme }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.item,
        {
          backgroundColor: currentTheme.cardBackground,
          borderColor: currentTheme.borderColor,
        },
      ]}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <Icon
        name="layers-search"
        size={13}
        color={currentTheme.primaryColor}
        style={styles.itemIcon}
      />
      <Text
        style={[styles.itemText, { color: currentTheme.textColor }]}
        numberOfLines={1}
      >
        {value.name}
      </Text>
      <Icon
        name="chevron-right"
        size={16}
        color={currentTheme.iconColor}
      />
    </TouchableOpacity>
  );
}

function CategoryItem({ value, onPress, currentTheme }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.item,
        {
          backgroundColor: currentTheme.cardBackground,
          borderColor: currentTheme.borderColor,
        },
      ]}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <Icon
        name="bookmark"
        size={13}
        color={currentTheme.primaryColor}
        style={styles.itemIcon}
      />
      <Text
        style={[styles.itemText, { color: currentTheme.textColor }]}
        numberOfLines={1}
      >
        {value}
      </Text>
      <Icon
        name="chevron-right"
        size={16}
        color={currentTheme.iconColor}
      />
    </TouchableOpacity>
  );
}

function SectionHeader({ sectionKey, title, count, currentTheme }) {
  const meta = SECTION_META[sectionKey] ?? { icon: 'magnify' };
  return (
    // One element, so that the number is read with its title.
    <View style={styles.sectionHeader} accessible accessibilityRole="header">
      <View style={[styles.sectionIconWrap, { backgroundColor: currentTheme.tagBackground }]}>
        <Icon name={meta.icon} size={15} color={currentTheme.primaryColor} />
      </View>
      <Text style={[styles.sectionTitle, { color: currentTheme.textColor }]}>
        {title}
      </Text>
      {count > 0 && (
        <View style={[styles.countBadge, { backgroundColor: currentTheme.tagBackground }]}>
          <Text style={[styles.countText, { color: currentTheme.primaryColor }]}>
            {Math.min(count, 5)}
          </Text>
        </View>
      )}
    </View>
  );
}

function WorksList({ sectionKey, title, values, currentTheme, libraryDAO, workDAO, setScreens, settingsDAO, historyDAO, progressDAO, kudoHistoryDAO, chapterDAO}) {
  // Hooks before the early return, so their order never changes between renders.
  const navigation = useNavigation();
  if (!values || values?.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader sectionKey={sectionKey} title={title} count={values.length} currentTheme={currentTheme} />
      <View style={[styles.itemsCard, { borderColor: currentTheme.borderColor }]}>
        {values.slice(0, 5).map((v, i) => (
          <View key={i}>
            <SmallBookCard
              work={v}
              theme={currentTheme}
              onPress={() => {
                navigation.push("Work", {
                  workId: v.id,
                  currentTheme: currentTheme,
                  settingsDAO: settingsDAO,
                  workDAO: workDAO,
                  libraryDAO: libraryDAO,
                  setScreens: setScreens,
                  historyDAO: historyDAO,
                  progressDAO: progressDAO,
                  kudoHistoryDAO: kudoHistoryDAO,
                  chapterDAO: chapterDAO,
                })
              }}
            />
            {i < Math.min(values.length, 5) - 1 && (
              <View style={[styles.divider, { backgroundColor: currentTheme.borderColor }]} />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function ItemsList({ sectionKey, title, values, currentTheme, setScreens, openTagSearch }) {
  // AO3's suggestions are tags in their original language: translated like tags
  // elsewhere ("Translate tags"), while the search keeps using the original.
  const shown = values.slice(0, 5);
  const translations = useTagTranslations(shown.map(v => v?.name));
  if (values.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader sectionKey={sectionKey} title={title} count={values.length} currentTheme={currentTheme} />
      <View style={[styles.itemsCard, { borderColor: currentTheme.borderColor }]}>
        {values.slice(0, 5).map((v, i) => (
          <View key={i}>
            <SearchItem
              value={v}
              translation={translations.get(v?.name)}
              currentTheme={currentTheme}
              onPress={() => {
                openTagSearch(v.id)
              }}
            />
            {i < Math.min(values.length, 5) - 1 && (
              <View style={[styles.divider, { backgroundColor: currentTheme.borderColor }]} />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function CategoryList({ sectionKey, title, values, currentTheme, setActiveScreen, openCategory }) {
  if (values.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader sectionKey={sectionKey} title={title} count={values.length} currentTheme={currentTheme} />
      <View style={[styles.itemsCard, { borderColor: currentTheme.borderColor }]}>
        {values.slice(0, 5).map((v, i) => (
          <View key={i}>
            <CategoryItem
              value={v}
              currentTheme={currentTheme}
              onPress={() => {
                openCategory(v)
                setActiveScreen("library")
              }}
            />
            {i < Math.min(values.length, 5) - 1 && (
              <View style={[styles.divider, { backgroundColor: currentTheme.borderColor }]} />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function PresetList({ sectionKey, title, values, currentTheme, setActiveScreen, openPreset }) {
  if (values.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader sectionKey={sectionKey} title={title} count={values.length} currentTheme={currentTheme} />
      <View style={[styles.itemsCard, { borderColor: currentTheme.borderColor }]}>
        {values.slice(0, 5).map((v, i) => (
          <View key={i}>
            <PresetItem
              value={v}
              currentTheme={currentTheme}
              onPress={() => {
                openPreset(v.name)
                setActiveScreen("browse")
              }}
            />
            {i < Math.min(values.length, 5) - 1 && (
              <View style={[styles.divider, { backgroundColor: currentTheme.borderColor }]} />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function EmptyState({ currentTheme, t }) {
  return (
    <View style={styles.emptyState}>
      <Icon name="magnify" size={48} color={currentTheme.iconColor} style={{ opacity: 0.4 }} />
      <Text style={[styles.emptyTitle, { color: currentTheme.textColor }]}>
        {t('global_search_start_searching')}
      </Text>
      <Text style={[styles.emptySubtitle, { color: currentTheme.secondaryTextColor }]}>
        {t('global_search_search_across')}
      </Text>
    </View>
  );
}

function Searching({ currentTheme, t }) {
  return (
    <ActivityIndicator
      style={styles.searching}
      size="large"
      color={currentTheme.primaryColor}
      accessibilityLabel={t('general_loading')}
    />
  );
}

// One of the two parts, empty beside the other.
function NothingHere({ searching, currentTheme, t }) {
  if (searching) return null;
  return (
    <Text style={[styles.nothingHere, { color: currentTheme.secondaryTextColor }]}>
      {t('global_search_no_results')}
    </Text>
  );
}

export default function GlobalSearchScreen({ currentTheme, searchTerm, setActiveScreen, libraryDAO, setScreens, settingsDAO, workDAO, historyDAO, progressDAO, kudoHistoryDAO, chapterDAO, openTagSearch, setSelectedPreset, setSelectedCollection }) {
  const { t } = useTranslation();
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchTerm);
  const latestTerm = useRef(searchTerm);
  latestTerm.current = searchTerm;
  const latestLibrarySearch = useRef(0);

  // Until every source has answered, an empty page means "not yet", not "nothing".
  const [searching, setSearching] = useState(!!searchTerm.trim());

  const [categoriesResults, setCategoriesResults] = useState([]);
  const [presetResults, setPresetResults] = useState([]);
  const [libraryResults, setLibraryResults] = useState([]);
  const [worksResult, setWorksResultResult] = useState([]);
  const [tags, setTags] = useState([]);
  const [fandoms, setFandoms] = useState([]);
  const [ships, setShips] = useState([]);
  const [chars, setChars] = useState([]);
  const [freeform, setFreeform] = useState([]);

  async function searchCategories(term) {
    const categories = await loadCategories();
    return categories.filter(s => s.toLowerCase().includes(term.toLowerCase()));
  }

  useEffect(() => {
    // Answers to an older term (the reader kept typing) are dropped, so they never
    // replace newer results or get translated.
    let live = true;
    const keep = set => value => {
      if (live) set(value);
    };
    // Errors for an older term are not shown either.
    const failed = (section, set) => e => {
      if (!live) return;
      set([]); // not the results of the term before
      // During a pause AO3 asked for, the requests fail at once; the pause notice
      // says so (shown already when one of them started the pause).
      if (e instanceof RateLimitedError) noticeUnlessShown(e);
      else Toast.show({
        type: "error",
        text1: t('global_search_failed', { section: t(section) }),
        text2: e.message,
        position: "bottom",
        bottomOffset: 100,
      });
    };
    setSearching(!!searchTerm.trim());
    // An emptied field is no search: back to the start page without the wait.
    if (!searchTerm.trim()) {
      setDebouncedSearchTerm('');
      setCategoriesResults([]); setPresetResults([]); setLibraryResults([]); setWorksResultResult([]);
      setTags([]); setFandoms([]); setShips([]); setChars([]); setFreeform([]);
      return undefined;
    }
    let kindsTimer;
    const timer = setTimeout(() => {
      const term = searchTerm.trim();
      setDebouncedSearchTerm(term);

      const sources = [
        searchCategories(term).then(keep(setCategoriesResults)),
        searchJsonPreset(term).then(keep(setPresetResults)),
        libraryDAO.search(term).then(keep(setLibraryResults)),
      ];
      // AO3's search runs from two characters on, like its tag suggestions below.
      if (term.length >= 2) {
        sources.push(
          fetchFilteredWorks({"work_search[query]": term, "work_search[sort_column]": "hits"})
            .then(keep(setWorksResultResult))
            .catch(failed('global_search_section_works', setWorksResultResult)),
        );
      } else {
        setWorksResultResult([]);
      }
      const noKinds = keep(() => {
        setFandoms([]); setShips([]); setChars([]); setFreeform([]);
      });
      const askKinds = () => Promise.all([
        autoComplete.fetchFandomSuggestions(term)
          .then(keep(setFandoms))
          .catch(failed('global_search_section_fandoms', setFandoms)),
        autoComplete.fetchRelationshipSuggestions(term)
          .then(keep(setShips))
          .catch(failed('global_search_section_relationships', setShips)),
        autoComplete.fetchCharacterSuggestions(term)
          .then(keep(setChars))
          .catch(failed('global_search_section_characters', setChars)),
        autoComplete.fetchFreeformSuggestions(term)
          .then(keep(setFreeform))
          .catch(failed('global_search_section_freeform', setFreeform)),
      ]);
      sources.push(
        // AO3 lists every tag of the four kinds here too: nothing here, nothing there. The
        // kinds are four more requests, sent only once the reader stays with this term.
        autoComplete.fetchAutocompleteSuggestions('tag', term)
          .then(found => {
            if (!live) return undefined;
            setTags(found);
            noKinds(); // those of the term before
            if (found.length === 0) return undefined;
            return new Promise(done => {
              kindsTimer = setTimeout(() => askKinds().then(done), KINDS_AFTER_MS);
            });
          })
          .catch(e => {
            noKinds();
            failed('global_search_section_all_tags', setTags)(e);
          }),
      );
      Promise.allSettled(sources).then(keep(() => setSearching(false)));
    }, 700);

    return () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(kindsTimer);
    };
  }, [libraryDAO, searchTerm]);

  // The library part alone: AO3 is not asked again.
  useLibraryRefresh(() => {
    const term = debouncedSearchTerm.trim();
    if (!term || term !== searchTerm.trim()) return;
    latestLibrarySearch.current += 1;
    const mine = latestLibrarySearch.current;
    libraryDAO
      .search(term)
      .then(found => {
        if (mine === latestLibrarySearch.current && latestTerm.current.trim() === term) {
          setLibraryResults(found);
        }
      })
      .catch(err => console.error('Error searching the library:', err));
  });

  const { columns, width } = useWideLayout();
  const textScale = useTextScale();
  const inTwo = columns > 1;
  // A width of its own, not a share of the row: Yoga kept the width of the text for a
  // share that comes back after a single column.
  const half = inTwo && { width: (width - 2 * PAGE_PADDING - CARD_GAP) / 2 };
  const pageSides = usePageSides();
  const hasWorks =
    categoriesResults.length > 0 ||
    (worksResult?.works?.length ?? 0) > 0 ||
    libraryResults.length > 0 ||
    presetResults.length > 0;
  const hasTags =
    tags.length > 0 ||
    fandoms.length > 0 ||
    ships.length > 0 ||
    chars.length > 0 ||
    freeform.length > 0;
  const hasResults = hasWorks || hasTags;

  // The search field is in the header and stays: its keyboard would cover the page.
  const openPage = name => {
    Keyboard.dismiss();
    setActiveScreen(name);
  };

  return (
    <ScrollView
      // Drawn anew for another text size, on a phone from above.
      key={IS_TABLET ? textScale : undefined}
      style={{ backgroundColor: currentTheme.backgroundColor }}
      contentContainerStyle={[styles.container, pageSides]}
      keyboardShouldPersistTaps="handled"
      // A tablet's keyboard covers half of the results.
      keyboardDismissMode={IS_TABLET ? 'on-drag' : undefined}
    >
      <TouchableOpacity
        style={[styles.libraryRow, { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor }]}
        activeOpacity={0.7}
        onPress={() => openPage("library")}
        accessibilityRole="button"
      >
        <View style={[styles.sectionIconWrap, { backgroundColor: currentTheme.tagBackground }]}>
          <Icon name="book-search-outline" size={15} color={currentTheme.primaryColor} />
        </View>
        <Text style={[styles.libraryText, { color: currentTheme.textColor }]}>
          {t('global_search_search_in_library')}
        </Text>
        {searchTerm ? (
          <Text style={[styles.libraryQuery, { color: currentTheme.secondaryTextColor }]} numberOfLines={1}>
            "{searchTerm.trim()}"
          </Text>
        ) : null}
        <Icon name="chevron-right" size={18} color={currentTheme.iconColor} />
      </TouchableOpacity>

      {!debouncedSearchTerm ? (
        <EmptyState currentTheme={currentTheme} t={t} />
      ) : !hasResults && searching ? (
        <Searching currentTheme={currentTheme} t={t} />
      ) : !hasResults ? (
        <View style={styles.emptyState}>
          <Icon name="magnify-close" size={48} color={currentTheme.iconColor} style={{ opacity: 0.4 }} />
          <Text style={[styles.emptyTitle, { color: currentTheme.textColor }]}>
            {t('global_search_no_results')}
          </Text>
          <Text style={[styles.emptySubtitle, { color: currentTheme.secondaryTextColor }]}>
            {t('global_search_nothing_found', { term: debouncedSearchTerm })}
          </Text>
        </View>
      ) : (
        <>
          {/* The works beside the tags on a wide tablet, else one above the other. */}
          <View style={inTwo && styles.two}>
            <View style={half}>
              <CategoryList
                sectionKey="categories"
                title={t('global_search_section_categories')}
                values={categoriesResults}
                currentTheme={currentTheme}
                setActiveScreen={openPage}
                openCategory={setSelectedCollection}
              />
              <PresetList
                sectionKey="presets"
                title={t('global_search_section_presets')}
                values={presetResults}
                currentTheme={currentTheme}
                setActiveScreen={openPage}
                openPreset={setSelectedPreset}
              />
              <WorksList
                sectionKey="library"
                title={t('global_search_section_library')}
                values={libraryResults.map(r => r.work)}
                currentTheme={currentTheme}
                settingsDAO={settingsDAO}
                workDAO={workDAO}
                libraryDAO={libraryDAO}
                setScreens={setScreens}
                historyDAO={historyDAO}
                progressDAO={progressDAO}
                kudoHistoryDAO={kudoHistoryDAO}
                chapterDAO={chapterDAO}
              />
              <WorksList
                sectionKey="works"
                title={t('global_search_section_works')}
                values={worksResult?.works}
                currentTheme={currentTheme}
                settingsDAO={settingsDAO}
                workDAO={workDAO}
                libraryDAO={libraryDAO}
                setScreens={setScreens}
                historyDAO={historyDAO}
                progressDAO={progressDAO}
                kudoHistoryDAO={kudoHistoryDAO}
                chapterDAO={chapterDAO}
              />
              {inTwo && !hasWorks && <NothingHere searching={searching} currentTheme={currentTheme} t={t} />}
            </View>
            <View style={half}>
              <ItemsList
                sectionKey="all_tags"
                title={t('global_search_section_all_tags')}
                values={tags}
                currentTheme={currentTheme}
                openTagSearch={openTagSearch}
              />
              <ItemsList
                sectionKey="fandoms"
                title={t('global_search_section_fandoms')}
                values={fandoms}
                currentTheme={currentTheme}
                openTagSearch={openTagSearch}
              />
              <ItemsList
                sectionKey="relationships"
                title={t('global_search_section_relationships')}
                values={ships}
                currentTheme={currentTheme}
                openTagSearch={openTagSearch}
              />
              <ItemsList
                sectionKey="characters"
                title={t('global_search_section_characters')}
                values={chars}
                currentTheme={currentTheme}
                openTagSearch={openTagSearch}
              />
              <ItemsList
                sectionKey="freeform"
                title={t('global_search_section_freeform')}
                values={freeform}
                currentTheme={currentTheme}
                openTagSearch={openTagSearch}
              />
              {inTwo && !hasTags && <NothingHere searching={searching} currentTheme={currentTheme} t={t} />}
            </View>
          </View>

          {searching ? (
            <Searching currentTheme={currentTheme} t={t} />
          ) : (
            <Text style={{color: currentTheme.placeholderColor}}>
              {t('global_search_end')}
            </Text>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 40,
  },

  libraryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.surface,
    borderWidth: hairline,
    marginBottom: 20,
  },
  libraryText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  libraryQuery: {
    fontSize: 13,
    maxWidth: 120,
  },

  two: { flexDirection: 'row', columnGap: CARD_GAP },
  nothingHere: { fontSize: 14, textAlign: 'center', paddingVertical: 32 },

  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  sectionIconWrap: {
    width: 26,
    height: 26,
    borderRadius: radius.icon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
    letterSpacing: 0.1,
  },
  countBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
  },

  itemsCard: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    overflow: 'hidden',
  },

  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  itemIcon: {
    marginTop: 1,
  },
  itemText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '400',
  },
  divider: {
    height: hairline,
  },

  searching: {
    paddingVertical: 32,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 260,
    lineHeight: 20,
  },
});