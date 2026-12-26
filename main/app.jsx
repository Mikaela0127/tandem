import React, {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Appearance,
  BackHandler,
  DeviceEventEmitter,
  Image,
  Keyboard,
  Linking,
  PermissionsAndroid,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  View,
} from 'react-native';
import i18n from 'i18next';
import Icon from 'react-native-vector-icons/MaterialIcons';

import SideMenu from './components/app/SideMenu';
import Sidebar from './components/app/Sidebar';
import SidebarButton from './components/app/SidebarButton';
import { COVERS_SIDEBAR, shellScreenLayout } from './components/app/shellScreen';
import { PLACES } from './components/app/places';
import { database } from './storage/DatabaseManager';
import { HistoryDAO } from './storage/dao/HistoryDAO';
import { WorkDAO } from './storage/dao/WorkDAO';
import { SettingsDAO } from './storage/dao/SettingsDAO';

import { AUTOMATIC, schemeFor, themeFor } from './utils/themeChoice';
import { withLiveTheme } from './utils/withLiveTheme';
import { onAppLayout, useTextScale } from './utils/windowSize';
import { useKeyCommands } from './utils/keyCommands';
import { useMacMenu } from './utils/macMenu';
import { forgetSearch, runSearch, runTagSearch, useSearch } from './utils/currentSearch';
import { searchFieldEvents } from './utils/searchField';
import { loadSidebar, ShellReady, showSidebar, useOwnTitle, useShell } from './utils/shell';
import { useDisplaySettings } from './utils/useDisplaySettings';
import { hairline, radius } from './utils/tokens';
import { column, IS_ANDROID_TABLET, IS_MAC, IS_TABLET } from './utils/tablet';
import { PAGE_PADDING, useWideLayout } from './utils/wideLayout';
import { hiddenFromScreenReader, TAB_ROLE } from './utils/accessibility';

import LibraryScreen from './screens/Library';
import UpdateScreen from './screens/Update';
import BrowseScreen from './screens/Browse';
import HistoryScreen from './screens/History';
import MoreScreen from './screens/More';
import { ReaderWrapper } from './screens/readerScreen';
import ChapterInfoScreen from './screens/workScreen';
import { LibraryDAO } from './storage/dao/LibraryDAO';
import { ProgressDAO } from './storage/dao/ProgressDAO';
import { KudoHistoryDAO } from './storage/dao/KudosHistoryDAO';
import CustomToast from './components/common/CustomToast';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import { setup, setupNotificationListeners } from './web/updater';
import { getJsonSettings, saveJsonSettings } from './storage/jsonSettings';
import { UpdateDAO } from './storage/dao/UpdateDAO';
import notifee from 'react-native-notify-kit';
import RNRestart from 'react-native-restart';
import { ChapterDAO } from './storage/dao/ChapterDAO';
import GlobalSearchScreen from './screens/GlobalSearchScreen';
import { Host } from 'react-native-portalize';
import WebviewFetcher from './web/WebviewFetcher';
import WholeWorkHost from './screens/translation/WholeWorkHost';
import MainOnboardScreen from './onboard/MainOnboardScreen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import './storage/LanguageManager';
import { useTranslation } from 'react-i18next';
import {
  createNavigationContainerRef,
  NavigationContainer,
  StackActions,
  useNavigation,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import UserInfoScreen from './screens/UserInfo';
import UserWorkScreen from './screens/more/UserWorkScreen';
import StorageScreen from './screens/more/StorageScreen';
import StatsScreen from './screens/more/StatsScreen';
import ReadLaterScreen from './screens/more/ReadLaterScreen';
import PreferencesScreen from './screens/more/Preferences';
import LoginScreen from './screens/more/LoginScreen';
import KudoHistoryScreen from './screens/more/KudoHistory';
import HelpScreen from './screens/more/HelpScreen';
import DebugScreen from './screens/more/DebugScreen';
import CategoryScreen from './screens/more/CategoryScreen';
import BookmarksScreen from './screens/more/BookmarksScreen';
import AboutScreen from './screens/more/AboutScreen';
import WordReplacer from './screens/more/WordReplacer';
import TranslationSettingsScreen from './screens/translation/TranslationSettingsScreen';
import TranslationSetupScreen from './screens/translation/TranslationSetupScreen';
import TranslationStorageScreen from './screens/translation/TranslationStorageScreen';
import TranslationUsageScreen from './screens/translation/TranslationUsageScreen';
import GlossaryListScreen from './screens/translation/GlossaryListScreen';
import GlossaryEditScreen from './screens/translation/GlossaryEditScreen';
import { initTranslationKeys } from './translation/configStore';
import {JSErrorScreen} from "./screens/JSErrorScreen";
import { deleteOldTemporaryBackups, finishInterruptedRestore } from './storage/Backups';

export const AppContext = createContext();
const Stack = createNativeStackNavigator();
export const navigationRef = createNavigationContainerRef();

// Screens that read the theme from their route params.
const themed = {
  Work: withLiveTheme(ChapterInfoScreen),
  Reader: withLiveTheme(ReaderWrapper, { keepsState: true }),
  User: withLiveTheme(UserInfoScreen),
  UserWork: withLiveTheme(UserWorkScreen),
  Storage: withLiveTheme(StorageScreen),
  Statistics: withLiveTheme(StatsScreen),
  ReadLater: withLiveTheme(ReadLaterScreen),
  Preferences: withLiveTheme(PreferencesScreen),
  Account: withLiveTheme(LoginScreen, { keepsState: true }),
  KudosHistory: withLiveTheme(KudoHistoryScreen),
  Help: withLiveTheme(HelpScreen),
  Debug: withLiveTheme(DebugScreen),
  Categories: withLiveTheme(CategoryScreen, { keepsState: true }),
  Bookmarks: withLiveTheme(BookmarksScreen),
  About: withLiveTheme(AboutScreen),
  WordReplacer: withLiveTheme(WordReplacer, { keepsState: true }),
  // These read the theme themselves; the setup and the glossary editor hold typed text.
  TranslationSettings: withLiveTheme(TranslationSettingsScreen, { keepsState: true }),
  TranslationUsage: withLiveTheme(TranslationUsageScreen),
  TranslationStorage: withLiveTheme(TranslationStorageScreen),
  GlossaryList: withLiveTheme(GlossaryListScreen, { keepsState: true }),
};

// What opens beside the list of More on a tablet, with the pages that these open.
const morePages = {
  ...themed,
  TranslationSetup: TranslationSetupScreen,
  GlossaryEdit: GlossaryEditScreen,
};
['Work', 'Reader', 'User', 'UserWork'].forEach(name => delete morePages[name]);

// Whether a page lies over the places.
const pageOver = () => navigationRef.isReady() && navigationRef.getRootState()?.index > 0;

// The page the reader is on.
const pageOnTop = () => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.key : undefined);

// Closes the pages over the places. By name of the navigator: More has one of its own on
// a tablet, which would take the action.
const closePages = () => {
  const state = navigationRef.isReady() ? navigationRef.getRootState() : null;
  if (state?.index > 0) navigationRef.dispatch({ ...StackActions.popToTop(), target: state.key });
};

// The search key pressed on a page over the places: a field out of the window cannot take
// the keyboard, so it waits until the page is away.
let focusWhenShown = null;
const onHomeShown = event => {
  if (event.data?.closing) return;
  focusWhenShown?.();
  focusWhenShown = null;
};

// A view of its own only where the screen reader has to be kept out of the pages. Never
// collapsed: the pages would be taken out of the window and put back when that changes.
const Pages = IS_ANDROID_TABLET ? View : Fragment;

const AppWrapper = () => {
  const wrapperStyle =
    Platform.OS === 'web'
      ? { flex: 1, width: '100%', height: '100%' }
      : { flex: 1 };

  // Props
  const { t } = useTranslation();

  const [searchTerm, setSearchTerm] = useState('');
  const [isSideMenuOpen, setIsSideMenuOpen] = useState(false);
  // The setting; `currentTheme` below is what it comes to.
  const [theme, setTheme] = useState(AUTOMATIC);
  const systemScheme = useColorScheme();
  const [isIncognitoMode, setIsIncognitoMode] = useState(false);
  const [viewMode, setViewMode] = useState('full');
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeScreen, setActiveScreen] = useState('library');
  // AO3's bot check lies over the whole app until the reader has answered it.
  const [challengeShown, setChallengeShown] = useState(false);

  const [linkingUrl, setLinkingUrl] = useState();

  const [databaseObj, setDatabaseObj] = useState(null);
  const [workDAO, setWorkDAO] = useState(null);
  const [historyDAO, setHistoryDAO] = useState(null);
  const [settingsDAO, setSettingsDAO] = useState(null);
  const [libraryDAO, setLibraryDAO] = useState(null);
  const [progressDAO, setProgressDAO] = useState(null);
  const [kudoDAO, setKudoDAO] = useState(null);
  const [kudoHistoryDAO, setKudoHistoryDAO] = useState(null);
  const [updateDAO, setupdateDAO] = useState(null);
  const [chapterDAO, setChapterDAO] = useState(null);
  const [jsonSettings, setJsonSettings] = useState();

  const [screens, setScreens] = useState([]);

  const [selectedCollection, setSelectedCollection] = useState(null);

  const contextRef = useRef({
    workDAO,
    libraryDAO,
    settingsDAO,
    historyDAO,
    progressDAO,
    kudoHistoryDAO,
    currentTheme,
  });

  const loadBooks = async () => {
    try {
      if (workDAO) {
        const booksData = await workDAO.getAll();
        setBooks(booksData);
      }
    } catch (error) {
      console.error('Error loading books:', error);
    }
  };

  useEffect(forgetSearch, []);
  // The words that lead to a list opened now: those of the search page, if it is on show.
  const onShow = useRef();
  onShow.current = { activeScreen, searchTerm };
  const leadingWords = () =>
    onShow.current.activeScreen === 'search' && !pageOver() ? onShow.current.searchTerm : '';
  const showResults = () => {
    closePages();
    setActiveScreen('browse');
  };
  /**
   * Shows on Browse what this form asks for, and nothing else. `typed`: the words it came from.
   * `firstPage`: see runSearch.
   */
  const openSearch = (form, { typed = leadingWords(), firstPage } = {}) => {
    if (runSearch({ ...form, typed }, { firstPage })) showResults();
  };
  // Uses only setters, refs and the navigation ref, so one function serves every render.
  const openTagSearch = useCallback(async tag => {
    // AO3 can take a while: who has gone on to a chapter or another place by then stays there.
    const page = pageOnTop();
    const place = onShow.current.activeScreen;
    const wanted = () => pageOnTop() === page && onShow.current.activeScreen === place;
    if (await runTagSearch(tag, { typed: leadingWords(), wanted })) showResults();
  }, []);

  // The page on top has the window for itself, so the sidebar of a tablet is away.
  const [covered, setCovered] = useState(false);
  // The whole sidebar lies over the pages. iOS keeps VoiceOver in it by itself.
  const [sidebarOver, setSidebarOver] = useState(false);
  const ready = !loading && !!jsonSettings?.finishedOnboarding;
  const goTo = useCallback((place, category) => {
    closePages();
    if (place === 'library') setSelectedCollection(category);
    setActiveScreen(place);
  }, []);

  //TODO: Make the app not load till it get that theme to avoid flash bangs
  const currentTheme = themeFor(theme, systemScheme);

  // The system's own dialogs, and the keyboard of iOS, follow the app's theme, not the phone's.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(schemeFor(theme));
  }, [theme]);

  return (
    <View style={wrapperStyle} onLayout={onAppLayout}>
      <AppContext.Provider
        value={{
          currentTheme,
          readerOpen: covered,
          searchTerm,
          setSearchTerm,
          books,
          viewMode,
          loadBooks,
          workDAO,
          historyDAO,
          progressDAO,
          settingsDAO,
          screens,
          setScreens,
          libraryDAO,
          setActiveScreen,
          setTheme,
          theme,
          setViewMode,
          kudoDAO,
          kudoHistoryDAO,
          openTagSearch,
          openSearch,
          updateDAO,
          databaseObj,
          chapterDAO,
          setSelectedCollection,
          selectedCollection,
          setJsonSettings,

          activeScreen,
          loading,
          setLoading,
          setDatabaseObj,
          setWorkDAO,
          setHistoryDAO,
          setSettingsDAO,
          setLibraryDAO,
          setProgressDAO,
          setKudoDAO,
          setKudoHistoryDAO,
          setupdateDAO,
          setChapterDAO,
          jsonSettings,
          contextRef,
          isSideMenuOpen,
          setIsSideMenuOpen,
          isIncognitoMode,
          setIsIncognitoMode,
          linkingUrl,
          setLinkingUrl,
          setBooks,
          goTo,
          challengeShown,
          t,
        }}
      >
        <Host>
          <GestureHandlerRootView {...hiddenFromScreenReader(challengeShown)}>
            <SafeAreaProvider style={{ flex: 1 }}>
              <JSErrorScreen currentTheme={currentTheme}>
                <ShellReady.Provider value={ready}>
                  <Pages {...(IS_ANDROID_TABLET && { style: styles.container, collapsable: false, ...hiddenFromScreenReader(sidebarOver) })}>
                  <NavigationContainer
                    ref={navigationRef}
                    onStateChange={state =>
                      setCovered(COVERS_SIDEBAR.includes(state?.routes[state.index]?.name))
                    }
                  >
                    <Stack.Navigator
                      screenOptions={{ headerShown: false }}
                      screenLayout={shellScreenLayout}
                      initialRouteName={'Home'}
                    >
                      <Stack.Screen
                        name={'Home'}
                        component={App}
                        listeners={{ transitionEnd: onHomeShown }}
                      />
                      <Stack.Screen name={'Work'} component={themed.Work} />
                      <Stack.Screen name={'Reader'} component={themed.Reader} />
                      <Stack.Screen name={'User'} component={themed.User} />
                      <Stack.Screen
                        name={'UserWork'}
                        component={themed.UserWork}
                      />
                      <Stack.Screen name={'Storage'} component={themed.Storage} />
                      <Stack.Screen name={'Statistics'} component={themed.Statistics} />
                      <Stack.Screen
                        name={'ReadLater'}
                        component={themed.ReadLater}
                      />
                      <Stack.Screen
                        name={'Preferences'}
                        component={themed.Preferences}
                      />
                      <Stack.Screen name={'Account'} component={themed.Account} />
                      <Stack.Screen
                        name={'KudosHistory'}
                        component={themed.KudosHistory}
                      />
                      <Stack.Screen name={'Help'} component={themed.Help} />
                      <Stack.Screen name={'Debug'} component={themed.Debug} />
                      <Stack.Screen
                        name={'Categories'}
                        component={themed.Categories}
                      />
                      <Stack.Screen
                        name={'Bookmarks'}
                        component={themed.Bookmarks}
                      />
                      <Stack.Screen name={'About'} component={themed.About} />
                      <Stack.Screen
                        name={'WordReplacer'}
                        component={themed.WordReplacer}
                      />
                      <Stack.Screen
                        name={'TranslationSettings'}
                        component={themed.TranslationSettings}
                      />
                      <Stack.Screen
                        name={'TranslationSetup'}
                        component={TranslationSetupScreen}
                      />
                      <Stack.Screen
                        name={'TranslationUsage'}
                        component={themed.TranslationUsage}
                      />
                      <Stack.Screen
                        name={'TranslationStorage'}
                        component={themed.TranslationStorage}
                      />
                      <Stack.Screen
                        name={'GlossaryList'}
                        component={themed.GlossaryList}
                      />
                      <Stack.Screen
                        name={'GlossaryEdit'}
                        component={GlossaryEditScreen}
                      />
                    </Stack.Navigator>
                  </NavigationContainer>
                  </Pages>
                  {IS_TABLET && ready ? <Sidebar covered={covered} goTo={goTo} onOver={setSidebarOver} /> : null}
                </ShellReady.Provider>
              </JSErrorScreen>
            </SafeAreaProvider>
          </GestureHandlerRootView>
          <WebviewFetcher theme={currentTheme} onChallenge={setChallengeShown} />
          <WholeWorkHost workDAO={workDAO} settingsDAO={settingsDAO} theme={currentTheme} />
        </Host>
        {/* The only one: messages go to the latest, which a page over it would hide. */}
        <CustomToast currentTheme={currentTheme} />
      </AppContext.Provider>
    </View>
  );
};

// The header lines up with the page under it: the column without its padding (2 x 16), the
// menu button (38) and the space before the button (12).
const headerContent = column && { maxWidth: column.maxWidth - 2 * 16 - 38 - 12 };

// `backToSearch`: only on a list that the search page led to.
const TopBar = ({
  currentTheme,
  activeScreen,
  setIsSideMenuOpen,
  searchTerm,
  setSearchTerm,
  setActiveScreen,
  backToSearch,
  fieldRef,
  challengeShown,
}) => {
  const insets = useSafeAreaInsets();
  const { columns } = useWideLayout();
  const { kind } = useShell();
  const bar = kind === 'bar';
  // Over the full width with pages of several columns, and then on every page, so the
  // buttons stay in place from one to the next.
  const wide = columns > 1 || !bar;
  const content = wide ? null : headerContent;
  const side = wide ? PAGE_PADDING : 16;
  const showSearch =
    activeScreen === 'library' ||
    activeScreen === 'search' ||
    activeScreen === 'browse';

  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.header,
        IS_TABLET && styles.headerTablet,
        IS_TABLET && bar && styles.centredRow,
        {
          backgroundColor: currentTheme.headerBackground,
          paddingTop: Math.max(insets.top, 8) + (IS_TABLET ? 4 : 0),
          paddingLeft: side + insets.left,
          paddingRight: side + insets.right,
          borderColor: currentTheme.borderColor,
        },
      ]}
    >
      <SidebarButton theme={currentTheme} />

      {showSearch ? (
        <View style={[styles.searchContainer, content, !bar && styles.searchBesideSidebar]}>
          {backToSearch ? (
            <TouchableOpacity
              onPress={backToSearch}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t('general_back')}
            >
              <Icon name="arrow-back" size={24} color={currentTheme.iconColor} />
            </TouchableOpacity>
          ) : (
            <Icon name="search" size={20} color={currentTheme.iconColor} />
          )}
          <TextInput
            ref={fieldRef}
            style={[
              styles.searchInput,
              {
                backgroundColor: currentTheme.inputBackground,
                color: currentTheme.textColor,
                borderColor: currentTheme.borderColor,
              },
            ]}
            placeholder={t('general_global_search_placeholder')}
            accessibilityLabel={t('general_global_search_placeholder')}
            placeholderTextColor={currentTheme.placeholderColor}
            value={searchTerm}
            // Android gives the focus to the first field when the page of a check goes
            // away: that must not open the search.
            editable={!challengeShown}
            {...searchFieldEvents(setSearchTerm, () => setActiveScreen('search'), searchTerm)}
          />
        </View>
      ) : (
        <View style={[styles.titleHeader, IS_TABLET && styles.inHeaderTablet, content]}>
          <Text
            style={[styles.headerTitle, { color: currentTheme.textColor }]}
            accessibilityRole="header"
          >
            {t('navigation_' + activeScreen)}
          </Text>
        </View>
      )}

      {bar ? (
        <TouchableOpacity
          style={[
            styles.menuButton,
            { backgroundColor: currentTheme.buttonBackground },
          ]}
          onPress={() => setIsSideMenuOpen(true)}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel={t('component_side_menu_title')}
        >
          <Icon name="menu" size={22} color={currentTheme.iconColor} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

// Places whose page has a title of its own, which is enough beside the sidebar.
const OWN_TITLE = ['update', 'history', 'more'];

const BottomNavigation = ({
  activeScreen,
  setActiveScreen,
  currentTheme,
  onDoubleTap,
  covered,
  onLayout,
}) => {
  const { t } = useTranslation();

  const insets = useSafeAreaInsets();

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.bottomNav,
        IS_TABLET && styles.centredRow,
        {
          backgroundColor: currentTheme.headerBackground,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          borderColor: currentTheme.borderColor,
        },
      ]}
      accessibilityRole="tablist"
      {...hiddenFromScreenReader(covered)}
    >
      {PLACES.map(item => (
        <TouchableOpacity
          key={item.key}
          style={[styles.navItemContainer, IS_TABLET && styles.navItemTablet]}
          onPress={() => {
            if (activeScreen === item.key) {
              onDoubleTap(item.key);
            } else {
              // A field that goes away with its page would hand the focus to the search
              // field on Android, which opens the search page.
              Keyboard.dismiss();
              setActiveScreen(item.key);
            }
          }}
          activeOpacity={0.7}
          accessibilityRole={TAB_ROLE}
          accessibilityState={{ selected: activeScreen === item.key }}
        >
          <View style={styles.navItemContent}>
            <Icon
              name={item.icon}
              size={24}
              color={
                activeScreen === item.key
                  ? currentTheme.primaryColor
                  : currentTheme.iconColor
              }
            />
            {/* One line at any text size, so the bar never covers the page's end. */}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.3}
              style={[
                styles.navItemLabel,
                {
                  color:
                    activeScreen === item.key
                      ? currentTheme.primaryColor
                      : currentTheme.iconColor,
                  fontSize: 12,
                  marginTop: 4,
                },
              ]}
            >
              {t(item.label)}
            </Text>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const App = () => {
  const {
    currentTheme,
    searchTerm,
    setSearchTerm,
    books,
    viewMode,
    loadBooks,
    workDAO,
    historyDAO,
    progressDAO,
    settingsDAO,
    screens,
    setScreens,
    libraryDAO,
    setActiveScreen,
    setTheme,
    theme,
    setViewMode,
    kudoDAO,
    kudoHistoryDAO,
    openTagSearch,
    openSearch,
    updateDAO,
    databaseObj,
    chapterDAO,
    setSelectedCollection,
    selectedCollection,
    setJsonSettings,
    activeScreen,
    loading,
    setLoading,
    setDatabaseObj,
    setWorkDAO,
    setHistoryDAO,
    setSettingsDAO,
    setLibraryDAO,
    setProgressDAO,
    setKudoDAO,
    setKudoHistoryDAO,
    setupdateDAO,
    setChapterDAO,
    jsonSettings,
    contextRef,
    isSideMenuOpen,
    setIsSideMenuOpen,
    isIncognitoMode,
    setIsIncognitoMode,
    linkingUrl,
    setLinkingUrl,
    setBooks,
    goTo,
    readerOpen,
    challengeShown,
  } = useContext(AppContext);

  // The search panel of Browse lies over the bottom navigation.
  const [navigationCovered, setNavigationCovered] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const insets = useSafeAreaInsets();
  const textScale = useTextScale();
  const shell = useShell();
  const ownTitle = useOwnTitle() && OWN_TITLE.includes(activeScreen);
  const settings = useDisplaySettings();

  const { t } = useTranslation();
  const hasAddedInitialScreen = useRef(false);

  const navigation = useNavigation();

  useEffect(() => {
    if (
      loading ||
      !libraryDAO ||
      !progressDAO ||
      !settingsDAO ||
      !workDAO ||
      hasAddedInitialScreen.current
    ) {
      return;
    }

    if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
      return;
    }

    const handleUrl = async url => {
      hasAddedInitialScreen.current = true;
      const workId = url.split('/')[4];

      navigation.push('Work', {
        key: `url_work_${workId}`,
        workId: workId,
        currentTheme: currentTheme,
        libraryDAO: libraryDAO,
        workDAO: workDAO,
        setScreens: setScreens,
        settingsDAO: settingsDAO,
        historyDAO: historyDAO,
        progressDAO: progressDAO,
        kudoHistoryDAO: kudoHistoryDAO,
        openTagSearch: openTagSearch,
        url: url,
        chapterDAO: chapterDAO,
      });
    };

    Linking.getInitialURL().then(url => {
      if (url != null) {
        handleUrl(url);
      }
    });

    const subscription = Linking.addEventListener('url', ({ url }) => {
      handleUrl(url);
    });

    return () => subscription.remove();
  }, [loading, libraryDAO, progressDAO, settingsDAO, workDAO]);

  useEffect(() => {
    contextRef.current = {
      workDAO,
      libraryDAO,
      settingsDAO,
      historyDAO,
      progressDAO,
      kudoHistoryDAO,
      currentTheme,
    };
  }, [
    workDAO,
    libraryDAO,
    settingsDAO,
    historyDAO,
    progressDAO,
    kudoHistoryDAO,
    currentTheme,
  ]);

  useEffect(() => {
    initializeApp();

    function unsubscribeForeground() {
      setupNotificationListeners(
        setActiveScreen,
        setScreens,
        (workId, chapterId) => handleNotificationOpen(workId, chapterId),
      );
    }

    const checkInitialNotification = async () => {
      const initialNotification = await notifee.getInitialNotification();

      if (initialNotification) {
        if (initialNotification.notification.id === 'updateComplete') {
          setActiveScreen('update');
        } else if (
          initialNotification.notification.data?.action === 'OPEN_WORK'
        ) {
          const { workId, chapterId } = initialNotification.notification.data;
          setTimeout(() => handleNotificationOpen(workId, chapterId), 1000);
        }
      }
    };

    checkInitialNotification();

    // The database stays open: on Android the next activity uses the same one, and may be
    // opening it already.
    return () => unsubscribeForeground();
  }, []);

  const handleDoubleTap = screenId => {
    DeviceEventEmitter.emit('doubleTap', screenId);
  };

  const handleNotificationOpen = async (workId, chapterNumber) => {
    const ctx = contextRef.current;

    if (!ctx.workDAO) return;

    try {
      const { fetchWorkFromWorkID } = require('./web/worksScreen/fetchWork');
      const work = await fetchWorkFromWorkID(workId, workDAO, chapterDAO);

      if (!work) return;

      let loadChapterIndex = null;

      if (chapterNumber && work.chapters && work.chapters.length > 0) {
        const targetNum = parseInt(chapterNumber);

        const foundIndex = work.chapters.findIndex(c => c.number === targetNum);

        if (foundIndex !== -1) {
          loadChapterIndex = foundIndex;
        } else if (targetNum <= work.chapters.length && targetNum > 0) {
          loadChapterIndex = targetNum - 1;
        }
      }

      console.log(
        `[Notification] Opening Work: ${work.title}, Index: ${loadChapterIndex}`,
      );
      navigation.push('Work', {
        key: `notif_${workId}_${Date.now()}`,
        workId: workId,
        currentTheme: ctx.currentTheme,
        libraryDAO: ctx.libraryDAO,
        workDAO: ctx.workDAO,
        setScreens: setScreens,
        settingsDAO: ctx.settingsDAO,
        historyDAO: ctx.historyDAO,
        progressDAO: ctx.progressDAO,
        kudoHistoryDAO: ctx.kudoHistoryDAO,
        openTagSearch: openTagSearch,
        loadChapter: loadChapterIndex,
        chapterDAO: ctx.chapterDAO,
      });

      setActiveScreen('update');
    } catch (e) {
      console.error('Failed to open work from notification', e);
    }
  };

  // On Browse the search box has the words that led to the list, or none.
  const { typed } = useSearch().form;
  const words = activeScreen === 'browse' ? typed : searchTerm;
  const backToSearch = () => {
    // The search page comes back with its own words. After a start of the app it has none.
    if (!searchTerm.trim()) setSearchTerm(typed);
    setActiveScreen('search');
  };
  // Back leads from a list to the search page that opened it, and from there to the library.
  const leavePlace = () => {
    if (activeScreen === 'browse' && typed) backToSearch();
    else if (activeScreen === 'search') setActiveScreen('library');
    else return false;
    return true;
  };
  const backAction = useRef(null);
  backAction.current = () => {
    // A page over this one: the navigation goes back.
    if (navigationRef.isReady() && navigationRef.canGoBack()) return false;
    if (screens.length > 0) return true;
    return leavePlace();
  };
  // Added once: the latest listener is asked first, and an open panel must come before this.
  useEffect(() => {
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => backAction.current());
    return () => backHandler.remove();
  }, []);

  const searchField = useRef(null);
  const wantsSearch = useRef(false);
  const holdSearchField = useCallback(field => {
    searchField.current = field;
    if (field && wantsSearch.current) field.focus();
    if (field) wantsSearch.current = false;
  }, []);
  // The field stays when the search page goes. Only a new focus opens the search again, and
  // its keyboard would cover the works.
  useEffect(() => {
    if (activeScreen !== 'search') searchField.current?.blur();
  }, [activeScreen]);
  const startSearch = () => {
    const covered = pageOver();
    closePages();
    setSearchTerm(words);
    if (searchField.current) {
      const focus = () => {
        setActiveScreen('search');
        searchField.current?.focus();
      };
      if (covered) focusWhenShown = focus;
      else focus();
    } else {
      wantsSearch.current = true;
      setActiveScreen('search');
    }
  };
  const goBack = () => {
    if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
    else leavePlace();
  };
  useKeyCommands([
    ...PLACES.map((place, index) => ({
      input: String(index + 1),
      command: true,
      title: t(place.label),
      run: () => {
        Keyboard.dismiss();
        goTo(place.key, null);
      },
    })),
    IS_MAC && {
      input: ',',
      command: true,
      title: `${t('screen_preferences_title')}…`,
      // Over the page the reader is on, to which Back returns.
      run: () =>
        navigation.navigate('Preferences', {
          ...screenProps,
          onRestartOnboarding: () => {
            closePages();
            setJsonSettings(prev => ({ ...prev, finishedOnboarding: false }));
          },
        }),
    },
    { input: 'f', command: true, title: t('keys_search'), run: startSearch },
    { input: '[', command: true, title: t('general_back'), run: goBack },
    // Not over the reader, where no sidebar is to be seen.
    shell.kind !== 'bar' && !readerOpen && {
      input: 's',
      command: true,
      control: true,
      title: t(shell.kind === 'hidden' ? 'sidebar_show' : 'sidebar_hide'),
      run: () => showSidebar(shell.kind === 'hidden'),
    },
  ], { active: useContext(ShellReady) });
  useMacMenu(t, i18n.language);

  // The sidebar has the settings of the menu.
  useEffect(() => {
    if (shell.kind !== 'bar') setIsSideMenuOpen(false);
  }, [shell.kind, setIsSideMenuOpen]);

  const initializeApp = async () => {
    // After a restore, the restarted app is the first to open the restored library. One that
    // was interrupted is finished here; the app starts again with the restored settings. A
    // failure is told by the open below.
    if (await finishInterruptedRestore().catch(() => false)) {
      RNRestart.restart();
      // On Android nothing restarts while the app is not in front yet, and this goes on.
      if (Platform.OS === 'ios') return;
    }

    // Deletes translation keys left by an earlier install (iOS keeps keychain items
    // after the app is deleted); retried on the first save if it fails here.
    initTranslationKeys().catch(() => undefined);
    const jsonSettings = await getJsonSettings();
    setJsonSettings(jsonSettings);
    setup(jsonSettings.time);

    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
      } catch (err) {
        console.error(err);
      }
    }

    await loadSidebar();
    deleteOldTemporaryBackups();

    try {
      const db = await database.open();
      // The restore was finished only now, after the settings were read.
      if (database.takeRestoreFinished()) RNRestart.restart();
      const newWorkDAO = new WorkDAO(db);
      const newHistoryDAO = new HistoryDAO(db);
      const newSettingsDAO = new SettingsDAO(db);
      const newLibraryDAO = new LibraryDAO(db);
      const newProgressDAO = new ProgressDAO(db);
      const newKudoHistoryDAO = new KudoHistoryDAO(db);
      const newUpdateDAO = new UpdateDAO(db);
      const newChapterDAO = new ChapterDAO(db);

      setDatabaseObj(db);
      setWorkDAO(newWorkDAO);
      setHistoryDAO(newHistoryDAO);
      setSettingsDAO(newSettingsDAO);
      setLibraryDAO(newLibraryDAO);
      setProgressDAO(newProgressDAO);
      setKudoHistoryDAO(newKudoHistoryDAO);
      setupdateDAO(newUpdateDAO);
      setChapterDAO(newChapterDAO);

      const loadedSettings = await newSettingsDAO.getSettings();
      setTheme(loadedSettings.theme);
      setIsIncognitoMode(loadedSettings.isIncognitoMode);
      setViewMode(loadedSettings.viewMode);

      const booksData = await newWorkDAO.getAll();
      setBooks(booksData);
    } catch (error) {
      console.error('Error initializing app:', error);
      Alert.alert(i18n.t('general_error'), i18n.t('app_init_failed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (workDAO) {
      loadBooks();
    }
  }, [workDAO]);

  useEffect(() => {
    const navBarColor =
      screens.length === 0
        ? currentTheme.headerBackground
        : currentTheme.backgroundColor;
    const isDark = currentTheme.name !== 'light';

    // The style is the colour of the buttons. The status bar belongs to StatusBar.
    SystemNavigationBar.setNavigationColor(
      navBarColor,
      isDark ? 'light' : 'dark',
      'navigation',
    );
  }, [currentTheme, screens]);

  const screenProps = {
    currentTheme: currentTheme,
    searchTerm,
    setSearchTerm,
    books,
    viewMode,
    loadBooks,
    workDAO,
    historyDAO,
    progressDAO,
    settingsDAO,
    screens,
    setScreens,
    libraryDAO,
    setActiveScreen,
    setTheme,
    theme,
    setViewMode,
    kudoDAO,
    kudoHistoryDAO,
    openTagSearch,
    openSearch,
    updateDAO,
    databaseObj,
    chapterDAO,
    setSelectedCollection,
    selectedCollection,
    setJsonSettings,
  };

  const renderScreen = () => {
    switch (activeScreen) {
      case 'library':
        return <LibraryScreen {...screenProps} />;
      case 'update':
        return <UpdateScreen {...screenProps} />;
      case 'browse':
        return <BrowseScreen {...screenProps} onSearchPanel={setNavigationCovered} />;
      case 'history':
        return <HistoryScreen {...screenProps} />;
      case 'more':
        return <MoreScreen {...screenProps} pages={morePages} barHeight={shell.kind === 'bar' ? barHeight : 0} />;
      case 'search':
        return <GlobalSearchScreen {...screenProps} />;
      default:
        return <LibraryScreen {...screenProps} />;
    }
  };

  if (loading || !currentTheme) {
    return (
      <>
        <SafeAreaView
          style={[
            styles.container,
            { backgroundColor: currentTheme.backgroundColor },
          ]}
        >
          <View style={styles.loadingContainer}>
            <Image
              style={{ width: 200, height: 200, marginBottom: 50 }}
              source={require('./res/CO3.png')}
            />
            <ActivityIndicator size="50" color={currentTheme.primaryColor} />
            <Text style={{ color: currentTheme.textColor }}>
              {t('general_loading')}
            </Text>
          </View>
        </SafeAreaView>
      </>
    );
  }

  if (!jsonSettings.finishedOnboarding) {
    return (
      <>
        <StatusBar
          barStyle={currentTheme.name === 'light' ? 'dark-content' : 'light-content'}
          backgroundColor={currentTheme.backgroundColor}
        />
        <View
          style={[
            styles.container,
            { backgroundColor: currentTheme.backgroundColor },
          ]}
        >
          <MainOnboardScreen
            theme={theme}
            setTheme={settings.setTheme}
            currentTheme={currentTheme}
            onFinish={() => {
              jsonSettings.finishedOnboarding = true;
              saveJsonSettings(jsonSettings).then(
                getJsonSettings().then(setJsonSettings),
              );
            }}
          />
        </View>
      </>
    );
  }

  if (screens.length !== 0) {
    return (
      <>
        <View
          style={[
            styles.container,
            { backgroundColor: currentTheme.backgroundColor },
          ]}
        >
          <StatusBar
            barStyle={currentTheme.name === 'light' ? 'dark-content' : 'light-content'}
            backgroundColor={currentTheme.backgroundColor}
          />
          <View
            style={[
              styles.screenWrapper,
              {
                flex: 1,
                paddingTop: insets.top,
                paddingBottom: insets.bottom,
              },
            ]}
          >
            {screens[screens.length - 1]}
          </View>
        </View>
      </>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      {/* A plain View: TopBar and BottomNavigation pad themselves by the safe
          area, so a SafeAreaView here doubled both gaps on iOS. */}
      <View style={styles.container}>
        <StatusBar
          barStyle={currentTheme.name === 'light' ? 'dark-content' : 'light-content'}
          backgroundColor={currentTheme.headerBackground}
        />

        {ownTitle ? null : (
          <TopBar
            key={`top ${textScale}`}
            currentTheme={currentTheme}
            activeScreen={activeScreen}
            setIsSideMenuOpen={setIsSideMenuOpen}
            searchTerm={words}
            setSearchTerm={setSearchTerm}
            setActiveScreen={setActiveScreen}
            backToSearch={activeScreen === 'browse' && typed ? backToSearch : undefined}
            fieldRef={holdSearchField}
            challengeShown={challengeShown}
          />
        )}

        {/* On a tablet the pages look after the text size themselves, and keep their place. */}
        <View
          key={IS_TABLET ? 'page' : `page ${textScale}`}
          style={[
            styles.container,
            { paddingLeft: insets.left, paddingRight: insets.right },
            ownTitle && { paddingTop: insets.top },
          ]}
        >
          {renderScreen()}
        </View>

        {shell.kind === 'bar' ? (
          <BottomNavigation
            key={`bar ${textScale}`}
            onLayout={IS_TABLET ? event => setBarHeight(event.nativeEvent.layout.height) : undefined}
            activeScreen={activeScreen}
            setActiveScreen={setActiveScreen}
            currentTheme={currentTheme}
            onDoubleTap={handleDoubleTap}
            covered={navigationCovered}
          />
        ) : null}

        <SideMenu
          key={`menu ${textScale}`}
          isOpen={isSideMenuOpen}
          onClose={() => setIsSideMenuOpen(false)}
          currentTheme={currentTheme}
          {...settings}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: hairline,
  },
  // As high on every page, whatever is in it.
  headerTablet: {
    paddingBottom: 12,
  },
  inHeaderTablet: {
    minHeight: 38,
    justifyContent: 'center',
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
  },
  searchBesideSidebar: {
    maxWidth: 520,
    marginRight: 0,
  },
  titleHeader: {
    flex: 1,
    marginRight: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '600',
  },
  searchInput: {
    flex: 1,
    marginLeft: 12,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radius.controlInner,
    fontSize: 16,
  },
  menuButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  mainContent: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 80,
  },
  titleContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  subtitle: {
    fontSize: 16,
    marginTop: 8,
    marginBottom: 20,
  },
  noBooks: {
    textAlign: 'center',
    marginTop: 40,
    fontSize: 16,
  },
  centredRow: {
    justifyContent: 'center',
  },
  bottomNav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 12,
    borderTopWidth: hairline,
  },
  navItemContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  navItemTablet: {
    maxWidth: 120,
  },
  navItemContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  navItemLabel: {
    textAlign: 'center',
    fontWeight: '500',
  },
});

export default AppWrapper;
