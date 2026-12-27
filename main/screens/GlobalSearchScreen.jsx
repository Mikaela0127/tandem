import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import autoComplete from '../web/browse/autoComplete';
import { fetchFilteredWorks } from '../web/browse/fetchWorks';
import BookCard from '../components/Library/BookCard';
import { CardDialogsHost } from '../components/Library/CardDialogs';
import SmallBookCard from '../components/common/SmallBookCard';
import Toast from 'react-native-toast-message';
import { RateLimitedError } from '../web/ao3Pace';
import { noticeUnlessShown, pauseText } from '../web/pauseNotice';
import { searchJsonPreset } from '../storage/jsonSearches';
import { getJsonSettings } from '../storage/jsonSettings';
import { loadCategories } from '../storage/categories';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useLibraryRefresh } from '../components/Library/useLibraryRefresh';
import { TagText, useTagTranslations } from './translation/tagTranslation';
import { hairline, radius } from '../utils/tokens';
import { IS_TABLET } from '../utils/tablet';
import { useTextScale } from '../utils/windowSize';
import { CARD_GAP, PAGE_PADDING, usePageSides, useWideLayout } from '../utils/wideLayout';
import { listedBook } from '../utils/workFacts';
import { toSearch } from '../utils/searchForm';
import { askedNow, newPage, pageLeft, stillStands } from '../utils/searchPage';

// How long the reader must have stopped typing before anything is searched.
const TYPED_AFTER_MS = 700;
// How long the tags of any kind stand alone before AO3 is asked for each kind.
const KINDS_AFTER_MS = 1000;
// How long the page goes back to its place: some cards get their height late.
const SETTLE_MS = 2000;

// What a section shows of its results at first. The tags have less where the works are below.
const SHOWN = 5;
const TAGS_ABOVE_WORKS = 3;
// The library gives a page of works.
const LIBRARY_PAGE = 20;

const NOTHING = {
  words: '',
  categories: [],
  presets: [],
  library: { works: [], total: 0 },
  works: null,
  settings: undefined,
  tags: [],
  fandoms: [],
  relationships: [],
  characters: [],
  freeform: [],
  // The sections that show all they have.
  open: {},
  // Why there are no works or no tags, as `{ title, body }`.
  failed: {},
  complete: false,
};
const NO_KINDS = { fandoms: [], relationships: [], characters: [], freeform: [] };

const SECTION_ICONS = {
  categories: 'bookmark-box-multiple-outline',
  presets: 'layers-search',
  library: 'bookmark-outline',
  works: 'book-outline',
  tags: 'tag-outline',
  fandoms: 'television-play',
  relationships: 'heart-outline',
  characters: 'account-outline',
  freeform: 'text-box-outline',
};

async function searchCategories(words) {
  const categories = await loadCategories();
  return categories.filter(s => s.toLowerCase().includes(words.toLowerCase()));
}

async function searchLibrary(libraryDAO, words) {
  const found = await libraryDAO.search(words, 1, LIBRARY_PAGE);
  const total = found.length < LIBRARY_PAGE ? found.length : await libraryDAO.getSearchCount(words);
  return { works: found.map(({ work }) => work), total };
}

// The form belongs to the answer: "See all" opens what is on show, also while other words are
// being typed or searched for.
async function searchWorks(words) {
  // From two characters on, like AO3's tag suggestions.
  if (words.length < 2) return null;
  const form = { anyField: words, sortBy: 'hits' };
  const asked = askedNow();
  return { ...(await fetchFilteredWorks(toSearch(form).filters)), form, asked };
}

function Item({ icon, text, translation, onPress, currentTheme }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.item, { backgroundColor: currentTheme.cardBackground }]}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <Icon name={icon} size={13} color={currentTheme.primaryColor} style={styles.itemIcon} />
      <TagText
        tag={text}
        translation={translation}
        style={[styles.itemText, { color: currentTheme.textColor }]}
        numberOfLines={1}
      />
      <Icon name="chevron-right" size={16} color={currentTheme.iconColor} />
    </TouchableOpacity>
  );
}

function SectionHeader({ name, title, count, currentTheme, children }) {
  return (
    <View style={styles.sectionHeader}>
      {/* One element, so that the number is read with its title. */}
      <View style={styles.sectionName} accessible accessibilityRole="header">
        <View style={[styles.sectionIconWrap, { backgroundColor: currentTheme.tagBackground }]}>
          <Icon name={SECTION_ICONS[name]} size={15} color={currentTheme.primaryColor} />
        </View>
        <Text style={[styles.sectionTitle, { color: currentTheme.textColor }]}>{title}</Text>
        {count ? (
          <View style={[styles.countBadge, { backgroundColor: currentTheme.tagBackground }]}>
            <Text style={[styles.countText, { color: currentTheme.primaryColor }]}>{count.toLocaleString()}</Text>
          </View>
        ) : null}
      </View>
      {children}
    </View>
  );
}

// The first rows of a kind of results, and all of them once the reader asks. `elsewhere`: shows
// them on another page, where this one does not have them all.
function Section({ name, title, values, total = values.length, shown = SHOWN, open, onOpen, elsewhere, currentTheme, renderRow }) {
  const { t } = useTranslation();
  if (values.length === 0) return null;
  const rows = open ? values : values.slice(0, shown);
  return (
    <View style={styles.section}>
      <SectionHeader name={name} title={title} count={total} currentTheme={currentTheme} />
      <View style={[styles.itemsCard, { borderColor: currentTheme.borderColor }]}>
        {rows.map((value, i) => (
          <View key={i} style={i > 0 && [styles.divided, { borderTopColor: currentTheme.borderColor }]}>
            {renderRow(value)}
          </View>
        ))}
        {total > rows.length && (
          <TouchableOpacity
            onPress={elsewhere ?? onOpen}
            style={[
              styles.showAll,
              styles.divided,
              { backgroundColor: currentTheme.cardBackground, borderTopColor: currentTheme.borderColor },
            ]}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={[styles.showAllText, { color: currentTheme.primaryColor }]}>
              {elsewhere
                ? t('global_search_see_all_total', { total: total.toLocaleString() })
                : t('global_search_show_all', { number: total.toLocaleString() })}
            </Text>
            <Icon name={elsewhere ? 'chevron-right' : 'chevron-down'} size={20} color={currentTheme.primaryColor} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function TagSection({ values, shown = SHOWN, open, openTagSearch, currentTheme, ...rest }) {
  // AO3's suggestions are tags in their original language: translated like tags
  // elsewhere ("Translate tags"), while the search keeps using the original.
  const translations = useTagTranslations((open ? values : values.slice(0, shown)).map(tag => tag?.name));
  return (
    <Section
      {...rest}
      values={values}
      shown={shown}
      open={open}
      currentTheme={currentTheme}
      renderRow={tag => (
        <Item
          icon="pound"
          text={tag.name}
          translation={translations.get(tag?.name)}
          onPress={() => openTagSearch(tag.id)}
          currentTheme={currentTheme}
        />
      )}
    />
  );
}

// A finger needs more height than the badge in the title's row has.
const REACH = { top: 12, bottom: 12, left: 8, right: 16 };

// The first works of AO3's search as the cards of Browse (`cards`), and the way to all of them.
function WorksSection({ title, found, openSearch, currentTheme, cards }) {
  const { t } = useTranslation();
  const works = found?.works ?? [];
  if (works.length === 0) return null;
  const total = found.total?.toLocaleString();
  const caption = total ? t('global_search_see_all_works_total', { total }) : t('global_search_see_all_works');
  const openAll = () =>
    openSearch(found.form, { typed: found.form.anyField, firstPage: stillStands(found.asked) ? found : undefined });
  const more = works.length > SHOWN;
  return (
    <View style={[styles.section, !more && styles.endsWithCard]}>
      <SectionHeader name="works" title={title} count={more ? 0 : works.length} currentTheme={currentTheme}>
        {more && (
          <TouchableOpacity
            onPress={openAll}
            style={[styles.countBadge, styles.seeAll, { backgroundColor: currentTheme.tagBackground }]}
            hitSlop={REACH}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={caption}
          >
            <Text style={[styles.seeAllText, { color: currentTheme.primaryColor }]}>
              {total ? t('global_search_see_all_total', { total }) : t('global_search_see_all')}
            </Text>
            <Icon name="chevron-right" size={16} color={currentTheme.primaryColor} />
          </TouchableOpacity>
        )}
      </SectionHeader>
      {cards}
      {more && (
        <TouchableOpacity
          onPress={openAll}
          style={[styles.allWorks, { backgroundColor: currentTheme.inputBackground }]}
          activeOpacity={0.7}
          accessibilityRole="button"
        >
          <Text style={[styles.allWorksText, { color: currentTheme.primaryColor }]}>{caption}</Text>
          <Icon name="chevron-right" size={20} color={currentTheme.primaryColor} />
        </TouchableOpacity>
      )}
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
function NothingHere({ searching, failed, currentTheme, t }) {
  if (searching) return null;
  return (
    <Text style={[styles.nothingHere, { color: currentTheme.secondaryTextColor }]}>
      {failed?.title ?? t('global_search_no_results')}
    </Text>
  );
}

function SearchPage({
  currentTheme,
  viewMode,
  searchTerm,
  setActiveScreen,
  setLibraryWords,
  libraryDAO,
  setScreens,
  settingsDAO,
  workDAO,
  historyDAO,
  progressDAO,
  kudoHistoryDAO,
  chapterDAO,
  openTagSearch,
  openSearch,
  setSelectedCollection,
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const words = searchTerm.trim();
  const latestWords = useRef(words);
  latestWords.current = words;
  const latestLibrarySearch = useRef(0);

  // Back from a list that this page opened, it is drawn at once as it was left.
  const kept = useRef(pageLeft(words));
  const [results, setResults] = useState({ ...NOTHING, ...kept.current?.found, words });
  const show = found => {
    setResults(known => ({ ...known, ...found }));
    Object.assign(kept.current.found, found);
  };
  // Until every source has answered, an empty page means "not yet", not "nothing".
  const searching = !!words && !(results.words === words && results.complete);

  // Drawn at its place, also anew for another text size (a phone draws everything anew then).
  const textScale = useTextScale();
  const page = useRef(null);
  const drawn = useRef(null);
  if (drawn.current?.textScale !== textScale) {
    drawn.current = { textScale, place: { x: 0, y: (words && kept.current?.place) || 0 } };
  }
  const { place } = drawn.current;
  // It goes back there until the reader moves it.
  const settling = useRef(false);
  useLayoutEffect(() => {
    settling.current = place.y > 0;
    const timer = setTimeout(() => (settling.current = false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [place]);

  useEffect(() => {
    // An emptied field is no search: back to the start page without the wait.
    if (!words) {
      setResults(NOTHING);
      return undefined;
    }
    // Answers to older words (the reader kept typing) are dropped, so they never
    // replace newer results or get translated.
    let live = true;
    let failures = false;
    let kindsTimer;
    const keep = section => found => {
      if (live) show({ [section]: found });
    };
    // The same words again: what AO3 has answered stands, and only the rest is asked for.
    const left = pageLeft(words);
    // Errors for older words are not shown either.
    const failed = (section, title) => e => {
      if (!live) return;
      failures = true;
      if (!left) show({ [section]: NOTHING[section] }); // not the results of the words before
      const paused = e instanceof RateLimitedError;
      // The HTTP library's own words are in English and name the whole address.
      const why = paused
        ? pauseText(e.retryAt)
        : { title: t('global_search_failed', { section: t(title) }), body: e.message === t('ao3_page_unknown') ? e.message : undefined };
      setResults(known => ({ ...known, failed: { ...known.failed, [section === 'works' ? 'works' : 'tags']: why } }));
      // During a pause AO3 asked for, the requests fail at once; the pause notice
      // says so (shown already when one of them started the pause).
      if (paused) noticeUnlessShown(e);
      else Toast.show({ type: 'error', text1: why.title, text2: why.body, position: 'bottom', bottomOffset: 100 });
    };
    const search = () => {
      if (left) {
        setResults({ ...NOTHING, ...left.found, words });
      } else {
        // The results of the words before stay until those of the new ones come.
        setResults(known => ({ ...known, words, open: {}, failed: {}, complete: false }));
        settling.current = false;
        page.current?.scrollTo({ y: 0, animated: false });
      }
      const mine = left ?? newPage(words);
      kept.current = mine;
      mine.works ??= searchWorks(words);

      const sources = [
        searchCategories(words).then(keep('categories')),
        searchJsonPreset(words).then(keep('presets')),
        searchLibrary(libraryDAO, words).then(keep('library')),
        getJsonSettings().then(keep('settings')),
        mine.works.then(keep('works')).catch(e => {
          mine.works = undefined;
          failed('works', 'global_search_section_works')(e);
        }),
      ];
      // Not those of the words before.
      const noKinds = () => {
        if (live && !left) show(NO_KINDS);
      };
      const askKinds = () => Promise.all([
        autoComplete.fetchFandomSuggestions(words)
          .then(keep('fandoms'))
          .catch(failed('fandoms', 'global_search_section_fandoms')),
        autoComplete.fetchRelationshipSuggestions(words)
          .then(keep('relationships'))
          .catch(failed('relationships', 'global_search_section_relationships')),
        autoComplete.fetchCharacterSuggestions(words)
          .then(keep('characters'))
          .catch(failed('characters', 'global_search_section_characters')),
        autoComplete.fetchFreeformSuggestions(words)
          .then(keep('freeform'))
          .catch(failed('freeform', 'global_search_section_freeform')),
      ]);
      sources.push(
        // AO3 lists every tag of the four kinds here too: nothing here, nothing there. The
        // kinds are four more requests, sent only once the reader stays with these words.
        autoComplete.fetchAutocompleteSuggestions('tag', words)
          .then(found => {
            if (!live) return undefined;
            keep('tags')(found);
            noKinds();
            if (found.length === 0) return undefined;
            return new Promise(done => {
              kindsTimer = setTimeout(() => askKinds().then(done), left ? 0 : KINDS_AFTER_MS);
            });
          })
          .catch(e => {
            noKinds();
            failed('tags', 'global_search_section_all_tags')(e);
          }),
      );
      Promise.allSettled(sources).then(() => {
        if (!live) return;
        show({ complete: true });
        // What failed is waited for again on the way back.
        mine.found.complete = !failures;
      });
    };
    const timer = setTimeout(search, left ? 0 : TYPED_AFTER_MS);

    return () => {
      live = false;
      clearTimeout(timer);
      clearTimeout(kindsTimer);
    };
  }, [libraryDAO, words]);

  // The library part alone: AO3 is not asked again.
  useLibraryRefresh(() => {
    // Nor before the search of these words, which asks it too.
    if (!words || !kept.current || results.words !== words) return;
    latestLibrarySearch.current += 1;
    const mine = latestLibrarySearch.current;
    searchLibrary(libraryDAO, words)
      .then(library => {
        if (mine === latestLibrarySearch.current && latestWords.current === words) show({ library });
      })
      .catch(err => console.error('Error searching the library:', err));
  });

  const { columns, width } = useWideLayout();
  const inTwo = columns > 1;
  // A width of its own, not a share of the row: Yoga kept the width of the text for a
  // share that comes back after a single column.
  const half = inTwo && { width: (width - 2 * PAGE_PADDING - CARD_GAP) / 2 };
  const pageSides = usePageSides();
  const { categories, presets, library, works, tags, fandoms, relationships, characters, freeform, failed } = results;
  const failure = failed.works ?? failed.tags;
  const hasWorks =
    categories.length > 0 || presets.length > 0 || library.works.length > 0 || (works?.works.length ?? 0) > 0;
  const hasTags = [tags, fandoms, relationships, characters, freeform].some(found => found.length > 0);
  const hasResults = hasWorks || hasTags;

  // The page is drawn at every letter that is typed; these large cards only for a change of their own.
  const cardWidth = half ? half.width : undefined;
  const cards = useMemo(
    () =>
      works?.works.slice(0, SHOWN).map(work => (
        <BookCard
          key={work.id}
          book={listedBook(work, t)}
          viewMode={viewMode}
          cardWidth={cardWidth}
          theme={currentTheme}
          jsonSettings={results.settings}
          setScreens={setScreens}
          libraryDAO={libraryDAO}
          workDAO={workDAO}
          settingsDAO={settingsDAO}
          historyDAO={historyDAO}
          progressDAO={progressDAO}
          kudoHistoryDAO={kudoHistoryDAO}
          chapterDAO={chapterDAO}
          openTagSearch={openTagSearch}
        />
      )),
    [
      works, t, viewMode, cardWidth, currentTheme, results.settings, setScreens, libraryDAO, workDAO, settingsDAO,
      historyDAO, progressDAO, kudoHistoryDAO, chapterDAO, openTagSearch,
    ],
  );

  // The search field is in the header and stays: its keyboard would cover the page.
  // `matching`: words that all works on show there have.
  const openLibrary = (matching = '') => {
    Keyboard.dismiss();
    setLibraryWords(matching);
    setActiveScreen('library');
  };
  const openWork = work =>
    navigation.push('Work', {
      workId: work.id,
      currentTheme,
      settingsDAO,
      workDAO,
      libraryDAO,
      setScreens,
      historyDAO,
      progressDAO,
      kudoHistoryDAO,
      chapterDAO,
      openTagSearch,
    });

  const section = name => ({
    name,
    open: results.open[name],
    onOpen: () => show({ open: { ...results.open, [name]: true } }),
    currentTheme,
  });
  const allTags = (
    <TagSection
      {...section('tags')}
      title={t('global_search_section_all_tags')}
      values={tags}
      shown={inTwo ? SHOWN : TAGS_ABOVE_WORKS}
      openTagSearch={openTagSearch}
    />
  );

  return (
    <ScrollView
      key={textScale}
      ref={page}
      style={{ backgroundColor: currentTheme.backgroundColor }}
      contentContainerStyle={[styles.container, pageSides]}
      contentOffset={place}
      onContentSizeChange={() => {
        if (settling.current) page.current?.scrollTo({ y: place.y, animated: false });
      }}
      onScrollBeginDrag={() => (settling.current = false)}
      onScroll={({ nativeEvent }) => {
        if (kept.current) kept.current.place = nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      // A tablet's keyboard covers half of the results.
      keyboardDismissMode={IS_TABLET ? 'on-drag' : undefined}
    >
      <TouchableOpacity
        style={[styles.libraryRow, { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor }]}
        activeOpacity={0.7}
        onPress={() => openLibrary(words)}
        accessibilityRole="button"
      >
        <View style={[styles.sectionIconWrap, { backgroundColor: currentTheme.tagBackground }]}>
          <Icon name="book-search-outline" size={15} color={currentTheme.primaryColor} />
        </View>
        <Text style={[styles.libraryText, { color: currentTheme.textColor }]}>
          {t('global_search_search_in_library')}
        </Text>
        {words ? (
          <Text style={[styles.libraryQuery, { color: currentTheme.secondaryTextColor }]} numberOfLines={1}>
            "{words}"
          </Text>
        ) : null}
        <Icon name="chevron-right" size={18} color={currentTheme.iconColor} />
      </TouchableOpacity>

      {!words ? (
        <EmptyState currentTheme={currentTheme} t={t} />
      ) : !hasResults && searching ? (
        <Searching currentTheme={currentTheme} t={t} />
      ) : !hasResults ? (
        <View style={styles.emptyState}>
          <Icon name="magnify-close" size={48} color={currentTheme.iconColor} style={{ opacity: 0.4 }} />
          <Text style={[styles.emptyTitle, { color: currentTheme.textColor }]}>
            {failure?.title ?? t('global_search_no_results')}
          </Text>
          <Text style={[styles.emptySubtitle, { color: currentTheme.secondaryTextColor }]}>
            {failure ? failure.body : t('global_search_nothing_found', { term: results.words })}
          </Text>
        </View>
      ) : (
        <>
          {/* The works beside the tags on a wide tablet, else one above the other: the tags of
              any kind first, which the large cards would push far down. */}
          <View style={inTwo && styles.two}>
            <View style={half}>
              <Section
                {...section('categories')}
                title={t('global_search_section_categories')}
                values={categories}
                renderRow={category => (
                  <Item
                    icon="bookmark"
                    text={category}
                    onPress={() => {
                      setSelectedCollection(category);
                      openLibrary();
                    }}
                    currentTheme={currentTheme}
                  />
                )}
              />
              <Section
                {...section('presets')}
                title={t('global_search_section_presets')}
                values={presets}
                renderRow={preset => (
                  <Item
                    icon="layers-search"
                    text={preset.name}
                    onPress={() => openSearch(preset.preset)}
                    currentTheme={currentTheme}
                  />
                )}
              />
              <Section
                {...section('library')}
                title={t('global_search_section_library')}
                values={library.works}
                total={library.total}
                elsewhere={
                  library.total > library.works.length
                    ? () => {
                        setSelectedCollection(null);
                        openLibrary(words);
                      }
                    : undefined
                }
                renderRow={work => (
                  <SmallBookCard work={work} theme={currentTheme} onPress={() => openWork(work)} />
                )}
              />
              {!inTwo && allTags}
              <WorksSection
                title={t('global_search_section_works')}
                found={works}
                openSearch={openSearch}
                currentTheme={currentTheme}
                cards={cards}
              />
              {/* A half of a wide page is never blank; elsewhere only what did not come is worth a line. */}
              {(failed.works || (inTwo && !hasWorks)) && (
                <NothingHere searching={searching} failed={failed.works} currentTheme={currentTheme} t={t} />
              )}
            </View>
            <View style={half}>
              {inTwo && allTags}
              <TagSection
                {...section('fandoms')}
                title={t('global_search_section_fandoms')}
                values={fandoms}
                openTagSearch={openTagSearch}
              />
              <TagSection
                {...section('relationships')}
                title={t('global_search_section_relationships')}
                values={relationships}
                openTagSearch={openTagSearch}
              />
              <TagSection
                {...section('characters')}
                title={t('global_search_section_characters')}
                values={characters}
                openTagSearch={openTagSearch}
              />
              <TagSection
                {...section('freeform')}
                title={t('global_search_section_freeform')}
                values={freeform}
                openTagSearch={openTagSearch}
              />
              {!hasTags && (inTwo || (failed.tags && failed.tags.title !== failed.works?.title)) && (
                <NothingHere searching={searching} failed={failed.tags} currentTheme={currentTheme} t={t} />
              )}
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

export default function GlobalSearchScreen(props) {
  if (!IS_TABLET) return <SearchPage {...props} />;
  return (
    <CardDialogsHost theme={props.currentTheme}>
      <SearchPage {...props} />
    </CardDialogsHost>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 150,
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
  // A card has 16 below it already.
  endsWithCard: { marginBottom: 4 },
  // Large text puts the way to all works under its title.
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  // Not flexShrink too: Yoga would take it for as narrow as it can get, and nothing would wrap.
  sectionName: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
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
    flexShrink: 1,
    letterSpacing: 0.1,
  },
  countBadge: {
    marginLeft: 'auto',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 10,
    paddingRight: 5,
    paddingVertical: 4,
  },
  seeAllText: { fontSize: 13, fontWeight: '600' },
  allWorks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.controlInner,
  },
  allWorksText: { fontSize: 16, fontWeight: '600', flexShrink: 1, textAlign: 'center' },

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
  divided: { borderTopWidth: hairline },
  showAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  showAllText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },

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