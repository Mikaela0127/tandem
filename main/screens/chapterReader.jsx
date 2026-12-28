import React, { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Modal from '../components/common/AppModal';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import LettersIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import AccessibleSlider from '../components/common/AccessibleSlider';
import { CommentsScreen } from '../components/Reader/commentsScreen';
import GestureIndicator from '../components/Reader/GestureIndicator';
import { ReaderDisplay, ReaderSheet } from '../components/Reader/ReaderDisplay';
import ReaderPanel, { PanelHeader } from '../components/Reader/ReaderPanel';
import { getJsonSettings } from '../storage/jsonSettings';
import Toast from 'react-native-toast-message';
import { hairline, mono } from '../utils/tokens';
import { focusScreenReader, hiddenFromScreenReader, useScreenReader } from '../utils/accessibility';
import { useBack } from '../utils/useBack';
import { useTextScale } from '../utils/windowSize';
import { IS_ANDROID_TABLET, IS_MAC, IS_TABLET, WEB_CONTENT_MODE } from '../utils/tablet';
import { EDGE_TO_EDGE } from '../utils/edgeToEdge';
import { READ_AT } from '../utils/readingProgress';
import { dressDialog } from '../utils/readingScreen';
import { useTranslation } from 'react-i18next';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useBeforeQuit } from '../utils/beforeQuit';
import { useSettled } from '../utils/justChanged';
import { useKeyCommands } from '../utils/keyCommands';
import InAppBrowser from '../utils/inAppBrowser';
import { useChineseFonts } from '../reader/chineseFonts';
import {
  gestureOptionsJs,
  gestureScript,
  PULL_THRESHOLD,
  SWIPE_THRESHOLD,
  tapAction,
} from '../reader/gestureScript';
import { macClickScript } from '../reader/macClickScript';
import { positionScript } from '../reader/positionScript';
import { pageThemeJs } from '../reader/pageTheme';
import {
  getReaderSettings,
  nearestSize,
  patchReaderSettings,
  textSize,
  useReaderSettings,
} from '../reader/readerSettings';
import { PAGE_ROOM, typeCssJs } from '../reader/typeCss';
import { useChapterEnd } from '../reader/useChapterEnd';
import { usePageType } from '../reader/usePageType';
import { idNow } from '../storage/chapterIds';
import { normalizeAnchor, onProgressSaved } from '../storage/dao/ProgressDAO';
// Tandem: bilingual translation (translation design 8).
import { applyWordReplaceRules } from '../reader/wordRules';
import { useChapterTranslation } from './translation/useChapterTranslation';
import { forLog } from '../web/hideFromLog';

const PROGRESS_SAVE_DEBOUNCE = 1000;
// Until the settings are asked for again if they could not be read.
const SETTINGS_PAUSE = 5000;
const TOP = { seg: 0, offset: 0 };
// In movedInRef in place of a chapter: another reader of it has saved a newer place since, or the page got
// to where it is in incognito mode.
const OVERTAKEN = 'overtaken';
// Between two new web views for a page whose process ends again and again.
const PAGE_PAUSE = 10000;
// Height of the bottom bar's first row, and of the second one that phones have.
const BOTTOM_BAR_HEIGHT = 50;
const TOOLS_HEIGHT = 56;
// A phone held sideways has the tools in the first row: its window is lower, and wide enough.
const LOW_WINDOW = 480;
const WIDE_WINDOW = 560;
// How long the bars take to come and go.
const BARS_FADE = 300;
const HIT_SLOP = { top: 6, bottom: 6 };
// The bars have a fixed width to share: with very large text, uncapped labels would be cut off.
const BAR_MAX_FONT_SCALE = 1.4;
// One screen on or back, for a tap at the side and for the keys: a few lines stay in sight.
const SCREEN_ON = { pages: 0.88 };
const SCREEN_BACK = { pages: -0.88 };
// The size that two fingers ask for.
const pinchedSize = scale => nearestSize(textSize(getReaderSettings()) * scale);

const ChapterReader = ({
                         currentTheme,
                         // The app's own, which decides which of the two papers is set.
                         appTheme,
                         workId,
                         workTitle,
                         chapterTitle,
                         chapterID,
                         // Those of the work.
                         firstChapterID,
                         lastChapterID,
                         htmlContent,
                         // If it was read to its end, it is read again from its start.
                         fromStart,
                         currentChapterIndex,
                         totalChapters,
                         hasNextChapter,
                         hasPreviousChapter,
                         onNextChapter,
                         onPreviousChapter,
                         // Those of the chapters beside this one, and how to translate them.
                         nextTitle,
                         previousTitle,
                         chapterTitles,
                         onProgressUpdate,
                         // Sees to a link on AO3 that the app has a page for; false for every other one.
                         openInApp,
                         // The place in the chapter left last, only for as long as the reader is open.
                         leftAt,
                         progressDAO,
                         historyDAO,
                         settingsDAO,
                         setScreens,
                         libraryDAO,
                         kudoHistoryDAO,
                         chapterDAO,
                         workDAO,
                         // See utils/readerPanels.js; the chapters stand in ReaderWrapper.
                         panels,
                       }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();

  const [barsShown, setBarsShown] = useState(false);
  // A screen reader cannot find the bars while they are hidden. The page starts under the
  // top bar then, which would cover its first lines for good.
  const screenReader = useScreenReader();
  // The sheet that stands in place of the bars, on a phone: 'light', 'text' or none.
  const [tool, setTool] = useState(null);
  const barsVisible = (barsShown || screenReader) && !tool;
  const [topBarHeight, setTopBarHeight] = useState(0);
  const [bottomBarHeight, setBottomBarHeight] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);
  const textScale = useTextScale();
  const window = useWindowDimensions();
  const [scrollProgress, setScrollProgress] = useState(0);
  const [webViewReady, setWebViewReady] = useState(false);
  // How many pages the web view has loaded: it can load the same chapter again.
  const [pageCount, setPageCount] = useState(0);
  // Undefined until the settings are asked for, and null while they cannot be read. A chapter opened in
  // incognito mode leaves no trace, so only false lets anything be stored.
  const [isIncognitoMode, setIsIncognitoMode] = useState();
  const [commentsVisible, setCommentsVisible] = useState(false);
  const [initialProgressLoaded, setInitialProgressLoaded] = useState(false);
  const [initialScrollAttempted, setInitialScrollAttempted] = useState(false);
  const [jsonSettings, setJsonSettings] = useState();

  const [modifiedHtmlContent, setModifiedHtmlContent] = useState(htmlContent);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const webViewRef = useRef(null);
  const indicatorRef = useRef(null);
  // Latest paragraph anchor reported by the WebView (see injected positionScript).
  const anchorRef = useRef(null);
  // Saved position waiting to be applied once this chapter's page is ready.
  const pendingPositionRef = useRef(null);
  // False until the saved position has been applied, so the brief scroll position at
  // the top of a freshly loaded page is never saved over the reader's real place.
  const positionRestoredRef = useRef(false);
  // True once this chapter's saved position has been read from the database.
  const positionLoadedRef = useRef(false);
  const currentProgressRef = useRef(0);
  // The chapter the reader has moved in since it was opened, or OVERTAKEN.
  const movedInRef = useRef(null);
  const chapterKey = `${workId}:${chapterID}`;
  // The chapter that has stood in the window as a whole for a while: it cannot be scrolled.
  const fitsRef = useRef(null);
  // A new place is saved once the page has rested for a second, and at once when its chapter is left.
  const waitingSaveRef = useRef(null);
  const saveTimerRef = useRef(null);
  const saveNow = useCallback(() => {
    clearTimeout(saveTimerRef.current);
    const save = waitingSaveRef.current;
    waitingSaveRef.current = null;
    save?.();
  }, []);
  useEffect(() => saveNow, [chapterKey, saveNow]);
  // And when the app goes away: Android stops its timers then, and can end it.
  useEffect(() => {
    const appState = AppState.addEventListener('change', state => {
      if (state !== 'active') saveNow();
    });
    return () => appState.remove();
  }, [saveNow]);
  // The reader runs under the home indicator; its controls sit above it.
  const insets = useSafeAreaInsets();
  // What stands at the bottom, over the page.
  const bottomHeight = tool ? sheetHeight || bottomBarHeight : barsVisible ? bottomBarHeight : 0;
  // Tandem: translation button, progress line, menus and the bridge's messages.
  const translation = useChapterTranslation({
    webViewRef,
    workId,
    chapterID,
    firstChapterID,
    lastChapterID,
    chapterKey,
    html: htmlContent,
    workTitle,
    workDAO,
    isIncognitoMode,
    theme: currentTheme,
    t,
    // The progress line: near the bottom edge while reading, over the bar or sheet while one shows.
    lineBottom: bottomHeight > 0 ? bottomHeight + 8 : insets.bottom + 16,
    onOpenMenu: IS_TABLET ? () => panels.toggle('right', 'translation') : undefined,
    onMenuAction: () => {
      if (panels.right.where === 'over') panels.close('right');
    },
  });

  // Apply the word replacer rule
  useEffect(() => {
    let current = true;
    applyWordReplaceRules(htmlContent)
      .catch(() => htmlContent)
      .then(result => {
        if (current) setModifiedHtmlContent(result);
      });
    return () => {
      current = false;
    };
  }, [htmlContent]);

  const focused = useIsFocused();
  // A link in the text can open another reader of this chapter over this one. What that one saves counts
  // until somebody moves here again.
  useEffect(
    () =>
      onProgressSaved(save => {
        if (focused || `${save.workId}:${save.chapterID}` !== `${workId}:${idNow(chapterID)}`) return;
        // This one's own last place, which was still waiting when it was covered.
        if (save.progress === currentProgressRef.current) return;
        movedInRef.current = OVERTAKEN;
      }),
    [focused, workId, chapterID],
  );
  // Again when a page that lay over the reader is gone: incognito mode can be switched there.
  useEffect(() => {
    if (!focused) return undefined;
    let left = false;
    let wait;
    const loadSettings = async () => {
      let isOn = null;
      try {
        isOn = (await settingsDAO.getSettings()).isIncognitoMode;
      } catch (error) {
        console.error('Error loading settings:', forLog(error));
      }
      // No answer: what was off can have been switched on since.
      setIsIncognitoMode(before => isOn ?? (before || null));
      if (isOn === null && !left) wait = setTimeout(loadSettings, SETTINGS_PAUSE);
      setJsonSettings(await getJsonSettings());
    };

    loadSettings();
    return () => {
      left = true;
      clearTimeout(wait);
    };
  }, [settingsDAO, focused]);

  // Load initial progress when chapterID changes and not in incognito. Once for a chapter: the page
  // stays where it is when incognito mode is switched, unless nothing was read in that mode yet.
  const placedRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    const loadInitialProgress = async () => {
      placedRef.current = null;
      anchorRef.current = null;
      pendingPositionRef.current = null;
      positionRestoredRef.current = false;
      positionLoadedRef.current = false;
      currentProgressRef.current = 0;
      movedInRef.current = null;

      // It is the open chapter again, after the next one did not come. What is stored can be an older place.
      const noted = leftAt?.current?.key === chapterKey ? leftAt.current : null;
      const last = isIncognitoMode !== false || noted?.unsaved ? noted : null;
      // One that was read to its end is read anew where the reader goes on to it again.
      const left = fromStart && last?.progress >= READ_AT ? null : last;
      if (isIncognitoMode || left) {
        setInitialProgressLoaded(true);
        setScrollProgress(left?.progress ?? 0);
        positionLoadedRef.current = true;
        if (!left) {
          positionRestoredRef.current = true;
          return;
        }
        currentProgressRef.current = left.progress;
        anchorRef.current = left.anchor;
        placedRef.current = chapterKey;
        // This place does not count until somebody moves here again.
        movedInRef.current = OVERTAKEN;
        pendingPositionRef.current = left;
        sendWebViewCommand('restorePosition', left);
        return;
      }

      if (progressDAO && chapterID) {
        try {
          const saved = await progressDAO.getPosition(workId, chapterID);
          // A late answer for a chapter the reader has already left is dropped.
          if (cancelled) return;
          // The end stays saved until the reader moves: a chapter that is only opened again stays read.
          const again = fromStart && saved.progress >= READ_AT;
          const { progress: savedProgress, anchor } = again ? { progress: 0, anchor: null } : saved;
          setScrollProgress(savedProgress);
          currentProgressRef.current = savedProgress;
          anchorRef.current = anchor;
          positionLoadedRef.current = true;
          placedRef.current = chapterKey;
          if (savedProgress > 0 || anchor) {
            pendingPositionRef.current = { key: `${workId}:${chapterID}`, progress: savedProgress, anchor };
            // For when incognito mode is switched on before anybody moves here. The place left in another chapter stays noted.
            if (leftAt && (leftAt.current?.key ?? chapterKey) === chapterKey) leftAt.current = pendingPositionRef.current;
            sendWebViewCommand('restorePosition', pendingPositionRef.current);
          } else {
            positionRestoredRef.current = true;
          }
        } catch (error) {
          if (cancelled) return;
          console.error('Error loading saved progress:', forLog(error));
          setScrollProgress(0);
          positionRestoredRef.current = true;
          positionLoadedRef.current = true;
        } finally {
          setInitialProgressLoaded(true);
        }
      } else {
        positionRestoredRef.current = true;
        positionLoadedRef.current = true;
        setInitialProgressLoaded(true); // If no progressDAO or chapterID, consider initial progress loaded
      }
    };

    // Only load initial progress once incognito mode was asked for, also where that gave no answer
    if (isIncognitoMode !== undefined && placedRef.current !== chapterKey) {
      loadInitialProgress();
    }
    return () => {
      cancelled = true;
    };

  }, [workId, chapterID, progressDAO, isIncognitoMode]);

  useEffect(() => {
    const manageHistory = async () => {
      if (!historyDAO || !workId || currentChapterIndex === undefined || isIncognitoMode !== false) {
        return;
      }

      try {
        const latestEntry = await historyDAO.getLatestEntry();
        const now = new Date().getTime();
        const oneHour = 60 * 60 * 1000;

        if (
          latestEntry &&
          latestEntry.workId === workId &&
          now - latestEntry.date < oneHour
        ) {
          await historyDAO.updateChapterEnd(latestEntry.id, currentChapterIndex, now);
          console.log('History updated');
        } else {
          const newEntry = {
            workId,
            date: now,
            chapter: currentChapterIndex,
            chapterEnd: currentChapterIndex,
          };
          await historyDAO.add(newEntry);
          console.log('New history entry created');
        }
      } catch (error) {
        console.error('Error managing history:', forLog(error));
      }
    };

    manageHistory();
  }, [workId, currentChapterIndex, historyDAO, isIncognitoMode]);

  useEffect(() => {
    if (!progressDAO || isIncognitoMode !== false) return;
    Promise.all([progressDAO.setLastRead(workId, chapterID), libraryDAO.updateReadIndex(workId)]).catch(error =>
      console.error('Error saving what was read last:', forLog(error)),
    );
  }, [workId, chapterID, progressDAO, libraryDAO, isIncognitoMode]);

  // Function to send commands to the WebView
  const sendWebViewCommand = useCallback((action, payload = {}) => {
    if (webViewRef.current) {
      const message = JSON.stringify({ action, payload });
      webViewRef.current.injectJavaScript(`
        if (window.onMessageFromReactNative) {
          window.onMessageFromReactNative(${message});
        }
        true;
      `);
    }
  }, []);

  // A theme change recolours the open page. Also once a page is ready: the change can
  // come while it loads.
  useEffect(() => {
    if (webViewReady) webViewRef.current?.injectJavaScript(pageThemeJs(currentTheme));
  }, [currentTheme, webViewReady]);

  // So do size, font and spacing of the text.
  const readerSettings = useReaderSettings();
  const typeCss = usePageType(webViewRef, pageCount, readerSettings, textScale);
  const [chineseFonts, takeChineseFonts] = useChineseFonts(webViewRef, pageCount);

  // The last lines can be scrolled clear of the bar, whether it shows or not, and of a sheet.
  const room = Math.max(PAGE_ROOM, Math.round(bottomBarHeight) + 36);
  const sheetRoom = tool ? Math.max(0, Math.round(sheetHeight) + 36 - room) : 0;
  const roomJs = `window.tdmSetRoom && window.tdmSetRoom(${room}, ${sheetRoom}); true;`;
  useEffect(() => {
    if (pageCount > 0) webViewRef.current?.injectJavaScript(roomJs);
  }, [roomJs, pageCount]);

  // Kudos and sharing, in that room.
  const chapterEnd = useChapterEnd({
    webViewRef,
    page: pageCount,
    workId,
    workTitle,
    workDAO,
    kudoHistoryDAO,
    textScale,
    toastTop: insets.top + topBarHeight + 8,
    below: screenReader ? bottomHeight : 0,
  });

  // A finger that moves to the side is a screen reader's own, and on a Mac there is none.
  const swipes = !screenReader && !IS_MAC;
  const gestureJs = `${gestureOptionsJs({
    previous: swipes && !!hasPreviousChapter,
    next: swipes && !!hasNextChapter,
    pinch: !screenReader,
  })} true;`;
  useEffect(() => {
    if (pageCount > 0) webViewRef.current?.injectJavaScript(gestureJs);
  }, [gestureJs, pageCount]);

  // The page is as large as the system's text size when it opens; textZoom follows a later
  // change on Android, and the place in the text is kept.
  const pageScale = useRef(textScale);
  useEffect(() => {
    if (Platform.OS !== 'android' || pageScale.current === textScale) return;
    pageScale.current = textScale;
    webViewRef.current?.injectJavaScript('window.tdmTextResized && window.tdmTextResized(); true;');
  }, [textScale]);

  // Reset state when chapter changes
  useEffect(() => {
    setScrollProgress(0);
    setWebViewReady(false);
    setInitialProgressLoaded(false); // Reset this so it reloads for the new chapter
    setInitialScrollAttempted(false); // Reset scroll attempt status
  }, [currentChapterIndex, workId, chapterID]);

  // The system can end the process of the page when memory is short, mostly while the app is away. An
  // empty page is left, which brings no bars either, so another web view takes its place: the chapter
  // is loaded again, at the same place. Android's old one must go at once. Under another screen it waits
  // until it is in front: readers that lie on one another would take the memory from each other without end.
  const [pageEnded, setPageEnded] = useState(false);
  const newPageAt = useRef(0);
  useEffect(() => {
    if (!pageEnded || !focused) return undefined;
    // At most that long, also when the clock has been set back meanwhile.
    const pause = Math.min(PAGE_PAUSE, Math.max(0, newPageAt.current + PAGE_PAUSE - Date.now()));
    // The way out of a chapter that ends it each time.
    if (pause > 0) setBarsShown(true);
    const wait = setTimeout(() => {
      newPageAt.current = Date.now();
      setPageEnded(false);
    }, pause);
    return () => clearTimeout(wait);
  }, [pageEnded, focused]);
  const onPageEnded = () => {
    setWebViewReady(false);
    setPageEnded(true);
  };

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: barsVisible ? 1 : 0,
      duration: BARS_FADE,
      useNativeDriver: true,
    }).start();
  }, [barsVisible, fadeAnim]);

  const onSliderValueChange = useCallback(
    (value) => {
      setScrollProgress(value);
      sendWebViewCommand('scrollToProgress', { progress: value });
    },
    [sendWebViewCommand],
  );

  const onSliderSlidingComplete = useCallback(
    async (value) => {
      onProgressUpdate?.(value);
      if (isIncognitoMode === false) {
        // Save immediately on slider complete. The slider sets a scroll fraction, so
        // any earlier paragraph anchor no longer describes this position.
        anchorRef.current = null;
        currentProgressRef.current = value;
        movedInRef.current = chapterKey;
        // The reader chose a place; a restore still waiting must not move them back.
        pendingPositionRef.current = null;
        positionRestoredRef.current = true;
        waitingSaveRef.current = () => progressDAO.set(workId, chapterID, value, null);
        saveNow();
      }
    },
    [onProgressUpdate, isIncognitoMode, workId, chapterID, chapterKey, progressDAO, saveNow]
  );

  // The other links leave the reader for the in-app browser, and only as http(s).
  const openExternal = useCallback(
    (url) => {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
      InAppBrowser.open(url, {
        // Android
        showTitle: true,
        toolbarColor: currentTheme.backgroundColor,
        enableUrlBarHiding: true,
        enableDefaultShare: true,
        forceCloseOnRedirection: false,
        // iOS
        dismissButtonStyle: 'close',
        preferredBarTintColor: currentTheme.backgroundColor,
        preferredControlTintColor: currentTheme.primaryColor,
      }).catch((e) => {
        Toast.show({
          type: "error",
          text1: t('reader_error_opening_link'),
          text2: e.message
        });
      });
    },
    [currentTheme.backgroundColor, currentTheme.primaryColor, t],
  );
  const openLink = useCallback(url => {
    if (!openInApp(url)) openExternal(url);
  }, [openInApp, openExternal]);

  // A tap on the text shows the bars, or puts away whatever stands over it.
  const toggleBars = useCallback(() => {
    setBarsShown(shown => !shown && !tool);
    setTool(null);
  }, [tool]);

  // Whether a tap at the side moves the text by a screen: what stands over the text goes first.
  const { sideTaps } = readerSettings;
  const sides = sideTaps && !screenReader && !barsShown && !tool;
  // Said once, at the first tap.
  const showTapHint = useCallback(() => {
    if (!sideTaps || screenReader || getReaderSettings().hintSeen) return;
    patchReaderSettings({ hintSeen: true });
    Toast.show({
      type: 'success',
      text1: t('reader_tap_hint'),
      text2: t('reader_tap_hint_more'),
      visibilityTime: 6000,
      // Not over the bar that the same tap may have brought.
      topOffset: insets.top + topBarHeight + 8,
    });
  }, [sideTaps, screenReader, t, insets.top, topBarHeight]);

  // The bars come back, and the screen reader to the button that opened the sheet.
  const toolButtons = useRef({});
  const closeTool = useCallback(() => {
    setTool(null);
    if (screenReader) setTimeout(() => focusScreenReader(toolButtons.current[tool]), BARS_FADE + 50);
  }, [tool, screenReader]);
  // The same after a panel that lay over the text. One that has got room beside it is still open.
  const panelsThat = where => [panels.left, panels.right].filter(panel => panel.where === where).map(panel => panel.what);
  const [over] = panelsThat('over');
  const beside = panelsThat('beside').join(' ');
  const wasOver = useRef();
  useEffect(() => {
    const before = wasOver.current;
    wasOver.current = over;
    if (!before || over || beside.includes(before) || !screenReader) return undefined;
    const wait = setTimeout(() => focusScreenReader(toolButtons.current[before]), 100);
    return () => clearTimeout(wait);
  }, [over, beside, screenReader]);
  // The second of two quick taps is not for the bars: the first has brought them, or has closed a
  // panel that lay over them. They take it themselves then, so that it does not reach the text either.
  const barsSettled = useSettled(`${barsVisible} ${over}`);
  const barsTouches = !barsVisible ? 'none' : barsSettled ? 'auto' : 'box-only';

  // On a phone the comments cover everything. Android's buttons under them are dressed as they show,
  // again for another paper, and whenever the app comes back: React Native then goes by its theme.
  // A page opened from the comments has the buttons for itself.
  useEffect(() => {
    if (!commentsVisible || !focused) return undefined;
    dressDialog(currentTheme);
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') dressDialog(currentTheme);
    });
    return () => appState.remove();
  }, [commentsVisible, focused, currentTheme]);

  const handleForwardButton = useCallback(async () => {
    if (!hasNextChapter) return;
    // Who goes on from its end has read the chapter, also where nobody has scrolled there: smaller
    // text or a turned device can bring the end into the window.
    if (isIncognitoMode === false && scrollProgress >= READ_AT) {
      waitingSaveRef.current = () => progressDAO.set(workId, chapterID, scrollProgress, anchorRef.current);
    } else if (isIncognitoMode === false && fitsRef.current === chapterKey) {
      waitingSaveRef.current = () => progressDAO.set(workId, chapterID, 1, anchorRef.current ?? TOP);
    }
    saveNow();
    onNextChapter?.();
  }, [hasNextChapter, onNextChapter, isIncognitoMode, scrollProgress, workId, chapterID, chapterKey, progressDAO, saveNow]);

  const handleBackButton = useCallback(async () => {
    if (!hasPreviousChapter) return;
    saveNow();
    onPreviousChapter?.();
  }, [hasPreviousChapter, onPreviousChapter, saveNow]);

  // Handle messages coming from the WebView
  const handleMessage = useCallback(
    (event) => {
      try {
        // Not from the chapter, whose page has no address of the web.
        if (/^https?:/i.test(event.nativeEvent.url ?? '')) return;
        const data = JSON.parse(event.nativeEvent.data);
        // Tandem: translation messages (tr:*) are handled, and never logged, there.
        if (translation.onMessage(data)) return;

        switch (data.type) {
          case 'webview-ready': {
            setWebViewReady(true);
            setPageCount(count => count + 1);
            // Of a page that went away under the finger.
            indicatorRef.current?.show(null);
            if (data.key === chapterKey) translation.onPageReady();
            if (data.key !== chapterKey || !positionLoadedRef.current) break;
            // A new page for this chapter, including a reload of the same chapter
            // (word replacement, settings): put the reader back where they were.
            const position = pendingPositionRef.current || {
              key: chapterKey,
              progress: currentProgressRef.current,
              anchor: anchorRef.current,
            };
            if (position.progress > 0 || position.anchor) {
              pendingPositionRef.current = position;
              positionRestoredRef.current = false;
              sendWebViewCommand('restorePosition', position);
            } else {
              positionRestoredRef.current = true;
            }
            break;
          }
          case 'link':
            openLink(data.url);
            break;
          case 'restored': {
            if (data.key === chapterKey) {
              pendingPositionRef.current = null;
              positionRestoredRef.current = true;
            }
            break;
          }
          case 'scroll': {
            if (data.key !== chapterKey) break;
            // Kept and saved only as a fraction in [0, 1] and a well-formed anchor.
            if (!Number.isFinite(data.progress)) break;
            const progress = Math.min(1, Math.max(0, data.progress));
            const anchor = normalizeAnchor(data.anchor);
            if (!positionRestoredRef.current) break;
            setScrollProgress(progress);
            // The page stands where it was put, at the place that is saved. There can be more text now,
            // in another size or with its translations: a chapter that was read stays read.
            if (data.moved === false) break;
            onProgressUpdate?.(progress);
            // So it does at the same letter of a high paragraph, whose place is another in new text.
            const read = data.moved === 'text' ? currentProgressRef.current : progress;
            anchorRef.current = anchor;
            currentProgressRef.current = read;
            if (leftAt) {
              const before = leftAt.current;
              // The same letter in new text: still a place that was not stored.
              const unsaved = isIncognitoMode !== false || (data.moved === 'text' && before?.key === chapterKey && before.unsaved === true);
              leftAt.current = { key: chapterKey, progress: read, anchor, unsaved };
            }
            if (isIncognitoMode !== false) {
              // The page stays here when the mode is switched off, and a place counts from then on.
              placedRef.current = chapterKey;
              movedInRef.current = OVERTAKEN;
              break;
            }
            // Only the text has changed here, at a place that does not count.
            if (data.moved === 'text' && movedInRef.current === OVERTAKEN) break;
            movedInRef.current = chapterKey;
            fitsRef.current = null;
            waitingSaveRef.current = () => {
              // Another reader of this chapter can have saved a newer place since.
              if (data.moved === 'text' && movedInRef.current === OVERTAKEN) return;
              progressDAO.set(workId, chapterID, read, anchor);
            };
            clearTimeout(saveTimerRef.current);
            // The page goes on for a moment when the app goes away in the middle of a scroll.
            if (AppState.currentState === 'background') saveNow();
            else saveTimerRef.current = setTimeout(saveNow, PROGRESS_SAVE_DEBOUNCE);
            break;
          }
          case 'fits': {
            if (data.key !== chapterKey || !positionLoadedRef.current || isIncognitoMode !== false) break;
            fitsRef.current = chapterKey;
            // Only going on tells that it was read, if there is a chapter after it.
            if (hasNextChapter || currentProgressRef.current >= READ_AT) break;
            currentProgressRef.current = 1;
            waitingSaveRef.current = () => progressDAO.set(workId, chapterID, 1, anchorRef.current ?? TOP);
            saveNow();
            break;
          }
          case 'tap': {
            const action = tapAction(data, { sides, hasNext: hasNextChapter });
            if (action === 'bars') toggleBars();
            else if (action === 'next') handleForwardButton();
            else if (action) sendWebViewCommand('scrollBy', action === 'on' ? SCREEN_ON : SCREEN_BACK);
            showTapHint();
            break;
          }
          case 'pull': {
            if (hasNextChapter && Number.isFinite(data.distance)) {
              indicatorRef.current?.show({ pull: data.distance });
            }
            break;
          }
          case 'pullEnd': {
            indicatorRef.current?.show(null);
            if (data.distance > PULL_THRESHOLD) handleForwardButton();
            break;
          }
          case 'swipe': {
            if (Number.isFinite(data.distance)) {
              indicatorRef.current?.show({ swipe: data.distance, next: data.next === true });
            }
            break;
          }
          case 'swipeEnd': {
            indicatorRef.current?.show(null);
            if (!(data.distance >= SWIPE_THRESHOLD)) break;
            if (data.next === true) handleForwardButton();
            else handleBackButton();
            break;
          }
          case 'pinch': {
            if (Number.isFinite(data.scale)) indicatorRef.current?.show({ size: pinchedSize(data.scale) });
            break;
          }
          case 'pinchEnd': {
            indicatorRef.current?.show(null);
            if (!Number.isFinite(data.scale)) break;
            const size = pinchedSize(data.scale);
            if (size !== textSize(getReaderSettings())) patchReaderSettings({ size, customSize: true });
            break;
          }
          case 'end': {
            if (data.key === chapterKey) chapterEnd.onTap(data);
            break;
          }
          case 'fonts': {
            takeChineseFonts(data.found);
            break;
          }
          case 'log': {
            // Page logs stay out of release builds' system log.
            if (__DEV__) console.log('WebView Log:', data.message);
            break;
          }
          default:
            console.log('RN: Unknown message type from WebView:', data.type);
        }
      } catch (error) {
        console.error('RN: Error handling message from WebView:', forLog(error));
      }
    },
    [
      onProgressUpdate,
      leftAt,
      openLink,
      toggleBars,
      sides,
      showTapHint,
      hasNextChapter,
      handleForwardButton,
      handleBackButton,
      isIncognitoMode,
      workId,
      chapterID,
      chapterKey,
      progressDAO,
      saveNow,
      sendWebViewCommand,
      translation,
      chapterEnd,
      takeChineseFonts,
    ]
  );

  useBack(closeTool, focused && tool !== null);
  // Else Android spends the first arrow or space on finding a view for the focus.
  useEffect(() => {
    if (IS_ANDROID_TABLET && webViewReady && focused) webViewRef.current?.requestFocus();
  }, [webViewReady, focused]);
  // A key that is held comes about 20 times a second: small steps, without starting a movement
  // anew each time.
  const scroll = payload => held =>
    sendWebViewCommand('scrollBy', held ? { pages: payload.pages / 4, held } : payload);
  useKeyCommands(
    [
      { input: ' ', title: t('keys_page_down'), run: scroll(SCREEN_ON) },
      { input: ' ', shift: true, title: t('keys_page_up'), run: scroll(SCREEN_BACK) },
      { input: 'pageDown', run: scroll(SCREEN_ON) },
      { input: 'pageUp', run: scroll(SCREEN_BACK) },
      { input: 'right', run: scroll(SCREEN_ON) },
      { input: 'left', run: scroll(SCREEN_BACK) },
      { input: 'down', run: scroll({ pages: 0.15 }) },
      { input: 'up', run: scroll({ pages: -0.15 }) },
      { input: 'home', run: scroll({ end: 'top' }) },
      { input: 'end', run: scroll({ end: 'bottom' }) },
      { input: 'up', command: true, run: scroll({ end: 'top' }) },
      { input: 'down', command: true, run: scroll({ end: 'bottom' }) },
      { input: 'right', command: true, title: t('screen_work_next_chapter'), run: handleForwardButton },
      { input: 'left', command: true, title: t('reader_previous_chapter'), run: handleBackButton },
      // The app's search would leave the chapter.
      { input: 'f', command: true, run: () => {} },
      ...(IS_MAC ? translation.keys : []),
    ],
    { active: focused },
  );

  // Without the wait that scrolling has, and also when that save has begun: it may not be done. In a
  // chapter that was only opened there is nothing to save, and if its place could not be read, this
  // would write the start of the chapter over it.
  useBeforeQuit(() => {
    if (isIncognitoMode !== false || movedInRef.current !== chapterKey) return undefined;
    return progressDAO.set(workId, chapterID, currentProgressRef.current, anchorRef.current);
  });

  const injectedJavaScript = `
    ${positionScript(chapterKey)}
    ${roomJs}
    ${translation.script}

    // Function to send logs from WebView to React Native
    function webViewLog(message) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'log', message: message }));
      }
    }
    
    // Define a global function that React Native can call
    window.onMessageFromReactNative = (message) => {
      switch (message.action) {
        case 'scrollTo':
          // Scroll to a specific position (e.g., 0 for top)
          window.scrollTo(0, message.payload.position);
          webViewLog('WebView: Scrolled to position ' + message.payload.position);
          break;
        case 'restorePosition':
          tdmRestorePosition(message.payload);
          break;
        case 'scrollToProgress':
          tdmReaderScrolls();
          // Scroll based on a progress value (0 to 1)
          window.scrollTo(0, message.payload.progress * tdmMaxScroll());
          webViewLog('WebView: Scrolled to progress ' + message.payload.progress);
          break;
        case 'scrollBy':
          tdmScrollBy(message.payload);
          break;
        // Add more cases for other commands as needed
        default:
          webViewLog('WebView: Unknown command from RN: ' + message.action);
      }
    };

    // Set viewport meta tag for responsiveness
    const meta = document.createElement('meta');
    meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
    meta.setAttribute('name', 'viewport');
    document.getElementsByTagName('head')[0].appendChild(meta);

    // Apply theme styles
    ${pageThemeJs(currentTheme)}
    ${typeCssJs(typeCss)}
    ${ jsonSettings && !jsonSettings.allowSelectingText &&
    "document.body.style.webkitUserSelect = 'none'; document.body.style.userSelect = 'none'"
    }
    document.body.style.webkitTapHighlightColor = 'transparent';

    // Handle scroll events and send progress to RN
    let scrollTimeout;
    function handleScroll() {
      tdmScrolling();
      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => {
        const position = tdmReportedPosition();
        if (position && window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(
            Object.assign({ type: 'scroll', key: TDM_CHAPTER_KEY }, position)
          ));
        }
      }, 50);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    tdmOnSettled = handleScroll;
    // A chapter whose text fits in the window need not be scrolled: told once it has stood there for a
    // while, with its translation if one is on its way.
    const tdmFits = setInterval(function () {
      if (document.hidden || document.readyState !== 'complete' || tdmMaxScroll() > tdmRoom) return;
      if (document.querySelector('.tdm-st-waiting')) return;
      clearInterval(tdmFits);
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'fits', key: TDM_CHAPTER_KEY }));
      }
    }, 5000);

    ${gestureJs}
    ${gestureScript}

    // Indicate that initial JavaScript has been injected and WebView is ready for commands
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'webview-ready', key: TDM_CHAPTER_KEY }));
    }
    // The reader has scrolled before anything could tell the app.
    if (window.scrollY > 0) handleScroll();
    // Last, so that a web view that cannot draw the buttons loses nothing else.
    ${chapterEnd.script}
    true;
  `;

  const renderPanelButton = (side, what, icon, label, Glyphs = Icon) => {
    const open = panels[side].what === what && panels[side].where !== 'away';
    return (
      <TouchableOpacity
        ref={view => {
          toolButtons.current[what] = view;
        }}
        style={styles.topBarButton}
        hitSlop={HIT_SLOP}
        onPress={() => panels.toggle(side, what)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
      >
        <Glyphs name={icon} size={22} color={open ? currentTheme.primaryColor : currentTheme.iconColor} />
      </TouchableOpacity>
    );
  };
  const topBarSide = [
    styles.topBarSide,
    IS_TABLET && (window.width < WIDE_WINDOW ? styles.topBarSideNarrow : styles.topBarSideTablet),
  ];

  const renderTopBar = () => (
    <Animated.View
      style={[
        styles.topBar,
        {
          backgroundColor: currentTheme.backgroundColor,
          borderBottomColor: currentTheme.borderColor,
          opacity: fadeAnim,
        },
      ]}
      pointerEvents={barsTouches}
      onLayout={({ nativeEvent }) => setTopBarHeight(nativeEvent.layout.height)}
    >
      <Fragment key={textScale}>
      <View style={topBarSide}>
        <TouchableOpacity
          style={styles.topBarButton}
          hitSlop={HIT_SLOP}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel={t('general_back')}
        >
          <Icon name="arrow-back" size={22} color={currentTheme.iconColor} />
        </TouchableOpacity>
        {IS_TABLET && renderPanelButton('left', 'chapters', 'format-list-bulleted', t('screen_work_chapters_header'))}
      </View>
      <View style={styles.titleContainer}>
        <Text
          style={[styles.workTitle, { color: currentTheme.textColor }]}
          accessibilityRole="header"
          numberOfLines={1}
          maxFontSizeMultiplier={BAR_MAX_FONT_SCALE}
        >
          {workTitle}
        </Text>
        <Text
          style={[
            styles.chapterTitle,
            { color: currentTheme.secondaryTextColor },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={BAR_MAX_FONT_SCALE}
        >
          {chapterTitle}
        </Text>
        {isIncognitoMode && (
          <Text
            style={[
              styles.incognitoIndicator,
              { color: currentTheme.primaryColor },
            ]}
          >
            {t('reader_incognito_mode')}
          </Text>
        )}
      </View>
      <View style={[topBarSide, IS_TABLET && styles.topBarSideTablet, styles.topBarActions]}>
        {IS_TABLET && renderPanelButton('right', 'display', 'format-letter-case', t('reader_display'), LettersIcon)}
        {IS_TABLET ? (
          renderPanelButton('right', 'comments', 'chat-bubble-outline', t('component_comments_title'))
        ) : (
          <TouchableOpacity
            style={styles.topBarButton}
            hitSlop={HIT_SLOP}
            onPress={() => setCommentsVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={t('component_comments_title')}
          >
            <Icon name="chat-bubble-outline" size={22} color={currentTheme.iconColor} />
          </TouchableOpacity>
        )}
        {translation.button}
        {IS_TABLET && renderPanelButton('right', 'translation', 'tune', t('translation_reader_menu_open'))}
      </View>
      </Fragment>
    </Animated.View>
  );

  const renderStep = (icon, label, enabled, onPress) => (
    <TouchableOpacity
      style={[styles.step, !enabled && styles.stepOff]}
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
    >
      <Icon name={icon} size={26} color={currentTheme.iconColor} />
    </TouchableOpacity>
  );

  // On a phone; a tablet has them in its top bar and panels.
  const tools = [
    ['chapters', 'format-list-bulleted', t('reader_tool_contents'), () => panels.toggle('left', 'chapters')],
    ['light', 'brightness-6', t('reader_tool_light'), () => setTool('light')],
    ['text', 'text-format', t('reader_tool_text'), () => setTool('text')],
  ];
  const toolsInFirstRow = window.height < LOW_WINDOW && window.width >= WIDE_WINDOW;
  const renderTool = ([name, icon, label, open]) => (
    <TouchableOpacity
      key={name}
      ref={view => {
        toolButtons.current[name] = view;
      }}
      style={toolsInFirstRow ? styles.step : styles.tool}
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={26} color={currentTheme.iconColor} />
      {toolsInFirstRow ? null : (
        <Text
          style={[styles.toolName, { color: currentTheme.secondaryTextColor }]}
          numberOfLines={1}
          maxFontSizeMultiplier={BAR_MAX_FONT_SCALE}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );

  const renderBottomBar = () => (
    <Animated.View
      style={[
        styles.bottomBar,
        {
          opacity: fadeAnim,
          paddingBottom: Math.max(8, insets.bottom),
          backgroundColor: currentTheme.backgroundColor,
          borderTopColor: currentTheme.borderColor,
        },
      ]}
      pointerEvents={barsTouches}
      onLayout={({ nativeEvent }) => setBottomBarHeight(nativeEvent.layout.height)}
    >
      <Fragment key={textScale}>
      <View style={[styles.bottomRow, IS_TABLET && styles.bottomRowTablet]}>
      {renderStep('chevron-left', t('reader_previous_chapter'), hasPreviousChapter, handleBackButton)}
      <Text
        style={[styles.progressText, { color: currentTheme.textColor }]}
        numberOfLines={1}
        maxFontSizeMultiplier={BAR_MAX_FONT_SCALE}
      >
        {Math.round(scrollProgress * 100)}%
      </Text>
      <AccessibleSlider
        style={[styles.slider, IS_TABLET && styles.sliderTablet]}
        minimumValue={0}
        maximumValue={1}
        value={scrollProgress}
        onValueChange={onSliderValueChange}
        onSlidingComplete={onSliderSlidingComplete}
        minimumTrackTintColor={currentTheme.accentFill}
        maximumTrackTintColor={currentTheme.borderColor}
        thumbTintColor={currentTheme.accentFill}
        accessibilityLabel={t('reader_progress')}
        valueText={`${Math.round(scrollProgress * 100)}%`}
        onStep={step => {
          const value = Math.min(1, Math.max(0, scrollProgress + step * 0.05));
          onSliderValueChange(value);
          onSliderSlidingComplete(value);
        }}
      />
      <Text
        style={[styles.chapterInfo, { color: currentTheme.secondaryTextColor }]}
        accessibilityLabel={t('reader_chapter_position', { number: currentChapterIndex + 1, total: totalChapters })}
        numberOfLines={1}
        maxFontSizeMultiplier={BAR_MAX_FONT_SCALE}
      >
        {currentChapterIndex + 1}/{totalChapters}
      </Text>
      {renderStep('chevron-right', t('screen_work_next_chapter'), hasNextChapter, handleForwardButton)}
      {!IS_TABLET && toolsInFirstRow ? tools.map(renderTool) : null}
      </View>
      {IS_TABLET || toolsInFirstRow ? null : <View style={styles.tools}>{tools.map(renderTool)}</View>}
      </Fragment>
    </Animated.View>
  );

  const comments = (
    <CommentsScreen
      panel={IS_TABLET}
      setCommentsVisible={IS_TABLET ? () => panels.close('right') : setCommentsVisible}
      currentTheme={currentTheme}
      singleChapter={totalChapters < 2}
      workOrChapterId={totalChapters < 2 ? workId : chapterID}
      chapterDAO={chapterDAO}
      historyDAO={historyDAO}
      kudoHistoryDAO={kudoHistoryDAO}
      libraryDAO={libraryDAO}
      progressDAO={progressDAO}
      setScreens={setScreens}
      settingsDAO={settingsDAO}
      workDAO={workDAO}
    />
  );

  return (
    <GestureHandlerRootView style={[styles.root, IS_TABLET && styles.withPanels]}>
      <View
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
        // As iOS does by itself under a view that is modal.
        {...(Platform.OS === 'android' && hiddenFromScreenReader(!!over))}
      >
        {pageEnded ? null : (
          <WebView
            ref={webViewRef}
            contentMode={WEB_CONTENT_MODE}
            textZoom={Platform.OS === 'android' ? Math.round(textScale * 100) : undefined}
            originWhitelist={['*']}
            allowFileAccess={true}
            source={{ html: modifiedHtmlContent || `<p>${t('reader_error_fallback')}</p>` }}
            style={styles.webView}
            containerStyle={screenReader ? { marginTop: topBarHeight, marginBottom: bottomHeight } : undefined}
            injectedJavaScript={IS_MAC ? macClickScript + injectedJavaScript : injectedJavaScript}
            onMessage={handleMessage}
            onContentProcessDidTerminate={onPageEnded}
            onRenderProcessGone={onPageEnded}
            showsVerticalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            onOpenWindow={(syntheticEvent) => openLink(syntheticEvent.nativeEvent.targetUrl)}
            onShouldStartLoadWithRequest={(req) => {
              const url = req.url ?? '';
              if (url === 'about:blank' || url.startsWith('about:blank#')) return true;
              // Only a link the reader tapped opens: not a subframe's load and, on iOS,
              // which reports it, not a navigation the page started by itself.
              if (req.isTopFrame === false) return false;
              if (Platform.OS === 'ios' && req.navigationType !== 'click') return false;
              openLink(url);
              return false;
            }}
          />
        )}
        <GestureIndicator
          ref={indicatorRef}
          bottom={bottomHeight || insets.bottom}
          nextTitle={nextTitle}
          previousTitle={previousTitle}
          titles={chapterTitles}
          theme={currentTheme}
        />
        {chapterEnd.anchor}
        {renderTopBar()}
        {renderBottomBar()}
        {tool ? (
          <ReaderSheet
            key={tool}
            tool={tool}
            theme={currentTheme}
            appTheme={appTheme}
            chinese={chineseFonts}
            onClose={closeTool}
            onHeight={setSheetHeight}
          />
        ) : null}
        {translation.overlay}

        {/* Android takes a dialog away with the page under it. On iOS it would hide a page that is
            opened from it, as that of a comment's author. */}
        {IS_TABLET ? null : (
          <Modal
            transparent={false}
            visible={commentsVisible && (focused || Platform.OS === 'android')}
            statusBarTranslucent={EDGE_TO_EDGE}
            navigationBarTranslucent={EDGE_TO_EDGE}
            onShow={() => dressDialog(currentTheme)}
            onRequestClose={() => setCommentsVisible(false)}
          >
            <View
              style={[
                styles.root,
                { backgroundColor: currentTheme.backgroundColor },
                EDGE_TO_EDGE && {
                  paddingTop: insets.top,
                  paddingRight: insets.right,
                  paddingBottom: insets.bottom,
                  paddingLeft: insets.left,
                },
              ]}
            >
              {comments}
            </View>
          </Modal>
        )}
      </View>
      {IS_TABLET ? (
        <ReaderPanel
          side="right"
          panel={panels.right}
          besideOther={panels.left.where === 'beside'}
          onClose={() => panels.close('right')}
          theme={currentTheme}
        >
          {panels.right.what === 'comments' ? (
            comments
          ) : panels.right.what === 'display' ? (
            <ReaderDisplay
              theme={currentTheme}
              appTheme={appTheme}
              chinese={chineseFonts}
              onClose={() => panels.close('right')}
            />
          ) : (
            <>
              <PanelHeader
                title={t('translation_reader_menu_title')}
                onClose={() => panels.close('right')}
                theme={currentTheme}
              />
              <ScrollView contentContainerStyle={[styles.panelMenu, { paddingBottom: insets.bottom + 12 }]}>
                <Fragment key={textScale}>{translation.menu}</Fragment>
              </ScrollView>
            </>
          )}
        </ReaderPanel>
      ) : null}
    </GestureHandlerRootView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  webView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    // The screen's SafeAreaView already clears the status bar. On a tablet the bar is as high as
    // the header of a panel beside it.
    paddingTop: Platform.OS === 'ios' || IS_TABLET ? 6 : 14,
    paddingBottom: 6,
    paddingHorizontal: 8,
    borderBottomWidth: hairline,
  },
  // Both sides have one width, so the title stays centred on the screen.
  topBarSide: {
    width: 80,
    flexDirection: 'row',
  },
  // Four buttons. Where the title would have too little room left, the side with fewer is smaller.
  topBarSideTablet: {
    width: 160,
  },
  topBarSideNarrow: {
    width: 80,
  },
  withPanels: { flexDirection: 'row' },
  panelMenu: { paddingVertical: 8 },
  topBarActions: {
    justifyContent: 'flex-end',
  },
  topBarButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleContainer: {
    flex: 1,
    alignItems: 'center',
  },
  workTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  chapterTitle: {
    fontSize: 13,
    marginTop: 2,
  },
  incognitoIndicator: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 6,
    borderTopWidth: hairline,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  bottomRowTablet: {
    justifyContent: 'center',
  },
  tools: {
    flexDirection: 'row',
    gap: 4,
    minHeight: TOOLS_HEIGHT,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  tool: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolName: {
    fontSize: 12,
  },
  step: {
    width: 44,
    height: BOTTOM_BAR_HEIGHT - 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: {
    opacity: 0.3,
  },
  progressText: {
    ...mono,
    minWidth: 36,
    fontSize: 13,
    fontWeight: '600',
  },
  chapterInfo: {
    ...mono,
    fontSize: 12,
  },
  slider: {
    flex: 1,
    height: 32,
    marginHorizontal: 8,
  },
  sliderTablet: {
    maxWidth: 560,
  },
});

export default ChapterReader;
