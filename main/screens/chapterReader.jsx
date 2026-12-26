import React, { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../components/common/AppModal';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Svg, { Circle } from 'react-native-svg';
import AccessibleSlider from '../components/common/AccessibleSlider';
import { CommentsScreen } from '../components/Reader/commentsScreen';
import ReaderPanel, { PanelHeader } from '../components/Reader/ReaderPanel';
import { getJsonSettings } from '../storage/jsonSettings';
import Toast from 'react-native-toast-message';
import { hairline, mono } from '../utils/tokens';
import { hiddenFromScreenReader, useScreenReader } from '../utils/accessibility';
import { useTextScale } from '../utils/windowSize';
import { IS_ANDROID_TABLET, IS_MAC, IS_TABLET, readerLine, WEB_CONTENT_MODE } from '../utils/tablet';
import { EDGE_TO_EDGE } from '../utils/edgeToEdge';
import { useTranslation } from 'react-i18next';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useBeforeQuit } from '../utils/beforeQuit';
import { useKeyCommands } from '../utils/keyCommands';
import InAppBrowser from '../utils/inAppBrowser';
import { macClickScript } from '../reader/macClickScript';
import { positionScript } from '../reader/positionScript';
import { pageThemeJs } from '../reader/pageTheme';
import { normalizeAnchor } from '../storage/dao/ProgressDAO';
// Tandem: bilingual translation (translation design 8).
import { applyWordReplaceRules } from '../reader/wordRules';
import { useChapterTranslation } from './translation/useChapterTranslation';

const PULL_THRESHOLD = 150;
const PROGRESS_SAVE_DEBOUNCE = 1000;
// Height of the bottom bar without the padding that lifts it over the home indicator.
const BOTTOM_BAR_HEIGHT = 50;
const HIT_SLOP = { top: 6, bottom: 6 };
// The bars have a fixed width to share: with very large text, uncapped labels would be cut off.
const BAR_MAX_FONT_SCALE = 1.4;

// The longest line of the text, on a tablet.
const lineJs = textScale => (IS_TABLET ? `document.body.style.maxWidth = '${readerLine(textScale)}';` : '');

const PullIndicator = ({ progress, theme }) => {
  const size = 60;
  const strokeWidth = 5;
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - circumference * progress;

  return (
    <View style={styles.pullIndicatorContainer}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={size / 2}
          fill={theme.cardBackground}
        />
        <Circle
          stroke={theme.primaryColor}
          fill="transparent"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Icon
        name="arrow-upward"
        size={28}
        color={theme.primaryColor}
        style={styles.pullIndicatorIcon}
      />
    </View>
  );
};

const ChapterReader = ({
                         currentTheme,
                         workId,
                         workTitle,
                         chapterTitle,
                         chapterID,
                         htmlContent,
                         currentChapterIndex,
                         totalChapters,
                         hasNextChapter,
                         hasPreviousChapter,
                         onNextChapter,
                         onPreviousChapter,
                         onProgressUpdate,
                         progressDAO,
                         historyDAO,
                         settingsDAO,
                         setScreens,
                         libraryDAO,
                         kudoHistoryDAO,
                         chapterDAO,
                         workDAO,
                         // Of a tablet (utils/readerPanels.js); the chapters stand in ReaderWrapper.
                         panels,
                       }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();

  const [barsShown, setBarsShown] = useState(false);
  // A screen reader cannot find the bars while they are hidden. The page starts under the
  // top bar then, which would cover its first lines for good.
  const screenReader = useScreenReader();
  const barsVisible = barsShown || screenReader;
  const [topBarHeight, setTopBarHeight] = useState(0);
  const textScale = useTextScale();
  const [scrollProgress, setScrollProgress] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const [webViewReady, setWebViewReady] = useState(false);
  // Null until the settings are read: a chapter opened in incognito mode leaves no trace.
  const [isIncognitoMode, setIsIncognitoMode] = useState(null);
  const [commentsVisible, setCommentsVisible] = useState(false);
  const [initialProgressLoaded, setInitialProgressLoaded] = useState(false);
  const [initialScrollAttempted, setInitialScrollAttempted] = useState(false);
  const [size, setSize] = useState(1);
  const [jsonSettings, setJsonSettings] = useState();

  const [modifiedHtmlContent, setModifiedHtmlContent] = useState(htmlContent);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const webViewRef = useRef(null);
  const progressSaveTimeoutRef = useRef(null);
  const lastSavedProgressRef = useRef(0);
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
  const lastSavedAnchorSegRef = useRef(null);
  // The chapter the reader has moved in since it was opened.
  const movedInRef = useRef(null);
  const chapterKey = `${workId}:${chapterID}`;
  const chapterKeyRef = useRef(chapterKey);
  chapterKeyRef.current = chapterKey;
  // The reader runs under the home indicator; its controls sit above it.
  const insets = useSafeAreaInsets();
  const bottomBarPadding = Math.max(8, insets.bottom);
  const bottomBarHeight = BOTTOM_BAR_HEIGHT + bottomBarPadding;
  // Tandem: translation button, progress line, menus and the bridge's messages.
  const translation = useChapterTranslation({
    webViewRef,
    workId,
    chapterID,
    chapterKey,
    workTitle,
    workDAO,
    theme: currentTheme,
    t,
    // The progress line: near the bottom edge while reading, over the bar while it shows.
    lineBottom: barsVisible ? bottomBarHeight + 8 : insets.bottom + 16,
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

  // Load settings when component mounts
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await settingsDAO.getSettings();
        setIsIncognitoMode(settings.isIncognitoMode);
        setSize(settings.fontSize);
        setJsonSettings(await getJsonSettings());
      } catch (error) {
        console.error('Error loading settings:', error);
        setIsIncognitoMode(known => known ?? false);
      }
    };

    loadSettings();
  }, [settingsDAO]);

  // Load initial progress when chapterID changes and not in incognito
  useEffect(() => {
    let cancelled = false;
    const loadInitialProgress = async () => {
      anchorRef.current = null;
      pendingPositionRef.current = null;
      positionRestoredRef.current = false;
      positionLoadedRef.current = false;
      currentProgressRef.current = 0;
      lastSavedAnchorSegRef.current = null;
      movedInRef.current = null;

      if (isIncognitoMode) {
        setInitialProgressLoaded(true);
        setScrollProgress(0); // Ensure progress is 0 in incognito
        lastSavedProgressRef.current = 0;
        positionRestoredRef.current = true;
        positionLoadedRef.current = true;
        return;
      }

      if (progressDAO && chapterID) {
        try {
          const { progress: savedProgress, anchor } = await progressDAO.getPosition(workId, chapterID);
          // A late answer for a chapter the reader has already left is dropped.
          if (cancelled) return;
          setScrollProgress(savedProgress);
          lastSavedProgressRef.current = savedProgress;
          currentProgressRef.current = savedProgress;
          anchorRef.current = anchor;
          lastSavedAnchorSegRef.current = anchor ? anchor.seg : null;
          positionLoadedRef.current = true;
          if (savedProgress > 0 || anchor) {
            pendingPositionRef.current = { key: `${workId}:${chapterID}`, progress: savedProgress, anchor };
            sendWebViewCommand('restorePosition', pendingPositionRef.current);
          } else {
            positionRestoredRef.current = true;
          }
        } catch (error) {
          if (cancelled) return;
          console.error('Error loading saved progress:', error);
          setScrollProgress(0);
          lastSavedProgressRef.current = 0;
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

    // Only load initial progress if incognito mode is determined
    if (typeof isIncognitoMode === 'boolean') {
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
          console.log(`History updated for work ${workId}. End chapter is now ${currentChapterIndex}`);
        } else {
          const newEntry = {
            workId,
            date: now,
            chapter: currentChapterIndex,
            chapterEnd: currentChapterIndex,
          };
          await historyDAO.add(newEntry);
          console.log(`New history entry created for work ${workId}, chapter ${currentChapterIndex}`);
        }
      } catch (error) {
        console.error('Error managing history:', error);
      }
    };

    manageHistory();
  }, [workId, currentChapterIndex, historyDAO, isIncognitoMode]);

  useEffect(() => {
    if (!progressDAO || isIncognitoMode !== false) return;
    Promise.all([progressDAO.setLastRead(workId, chapterID), libraryDAO.updateReadIndex(workId)]).catch(error =>
      console.error('Error saving what was read last:', error),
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

  // The page is as large as the system's text size when it opens; textZoom follows a later
  // change on Android, and the place in the text is kept.
  const pageScale = useRef(textScale);
  useEffect(() => {
    if (Platform.OS !== 'android' || pageScale.current === textScale) return;
    pageScale.current = textScale;
    webViewRef.current?.injectJavaScript(`${lineJs(textScale)} window.tdmTextResized && window.tdmTextResized(); true;`);
  }, [textScale]);

  // Reset state when chapter changes
  useEffect(() => {
    setScrollProgress(0);
    setPullDistance(0);
    setWebViewReady(false);
    setInitialProgressLoaded(false); // Reset this so it reloads for the new chapter
    setInitialScrollAttempted(false); // Reset scroll attempt status
    lastSavedProgressRef.current = 0;

    if (progressSaveTimeoutRef.current) {
      clearTimeout(progressSaveTimeoutRef.current);
    }
  }, [currentChapterIndex, workId, chapterID]);

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: barsVisible ? 1 : 0,
      duration: 300,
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
      if (!isIncognitoMode) {
        if (progressSaveTimeoutRef.current) clearTimeout(progressSaveTimeoutRef.current);
        // Save immediately on slider complete. The slider sets a scroll fraction, so
        // any earlier paragraph anchor no longer describes this position.
        anchorRef.current = null;
        lastSavedAnchorSegRef.current = null;
        currentProgressRef.current = value;
        movedInRef.current = chapterKey;
        // The reader chose a place; a restore still waiting must not move them back.
        pendingPositionRef.current = null;
        positionRestoredRef.current = true;
        progressDAO.set(workId, chapterID, value, null);
        lastSavedProgressRef.current = value; // Update last saved reference
      }
    },
    [onProgressUpdate, isIncognitoMode, workId, chapterID, chapterKey, progressDAO]
  );

  // Links leave the reader for the in-app browser, and only as http(s).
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

  const toggleBars = useCallback(() => {
    setBarsShown(shown => !shown);
  }, []);

  // Handle messages coming from the WebView
  const handleMessage = useCallback(
    (event) => {
      try {
        const data = JSON.parse(event.nativeEvent.data);
        // Tandem: translation messages (tr:*) are handled, and never logged, there.
        if (translation.onMessage(data)) return;

        switch (data.type) {
          case 'webview-ready': {
            setWebViewReady(true);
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
            anchorRef.current = anchor;
            currentProgressRef.current = progress;
            movedInRef.current = chapterKey;
            setScrollProgress(progress);
            onProgressUpdate?.(progress);

            // Debounce saving progress
            if (!isIncognitoMode && positionRestoredRef.current) {
              if (progressSaveTimeoutRef.current) {
                clearTimeout(progressSaveTimeoutRef.current);
              }
              const savedKey = chapterKey;
              progressSaveTimeoutRef.current = setTimeout(() => {
                // The reader may have changed chapter since: still save this position
                // for its own chapter, but leave the new chapter's state alone.
                if (chapterKeyRef.current !== savedKey) {
                  progressDAO.set(workId, chapterID, progress, anchor);
                  return;
                }
                // Only save if progress has actually changed significantly
                const anchorSeg = anchor ? anchor.seg : null;
                if (
                  Math.abs(progress - lastSavedProgressRef.current) > 0.01 || // 1% change threshold
                  anchorSeg !== lastSavedAnchorSegRef.current || // moved to another paragraph
                  (progress >= 1 && lastSavedProgressRef.current < 1) // reached the end
                ) {
                  progressDAO.set(workId, chapterID, progress, anchor);
                  lastSavedProgressRef.current = progress;
                  lastSavedAnchorSegRef.current = anchorSeg;
                  console.log(`Progress saved: ${Math.round(progress * 100)}%`);
                }
              }, PROGRESS_SAVE_DEBOUNCE);
            }
            break;
          }
          case 'tap': {
            toggleBars();
            break;
          }
          case 'pull': {
            if (hasNextChapter && Number.isFinite(data.distance)) {
              setPullDistance(data.distance);
            }
            break;
          }
          case 'pullEnd': {
            if (hasNextChapter && Number.isFinite(data.distance) && data.distance > PULL_THRESHOLD) {
              onNextChapter?.();
            }
            setPullDistance(0);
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
        console.error('RN: Error handling message from WebView:', error);
      }
    },
    [
      onProgressUpdate,
      toggleBars,
      hasNextChapter,
      onNextChapter,
      isIncognitoMode,
      workId,
      chapterID,
      chapterKey,
      progressDAO,
      sendWebViewCommand,
      translation,
    ]
  );

  const handleForwardButton = useCallback(async () => {
    if (hasNextChapter) {
      if (progressSaveTimeoutRef.current) clearTimeout(progressSaveTimeoutRef.current);
      if (!isIncognitoMode && scrollProgress > 0 && positionRestoredRef.current) {
        progressDAO.set(workId, chapterID, scrollProgress, anchorRef.current);
        lastSavedProgressRef.current = scrollProgress;
      }
      onNextChapter?.();
    }
  }, [hasNextChapter, onNextChapter, isIncognitoMode, scrollProgress, workId, chapterID, progressDAO]);

  const handleBackButton = useCallback(async () => {
    if (hasPreviousChapter) {
      if (progressSaveTimeoutRef.current) clearTimeout(progressSaveTimeoutRef.current);
      if (!isIncognitoMode && scrollProgress > 0 && positionRestoredRef.current) {
        progressDAO.set(workId, chapterID, scrollProgress, anchorRef.current);
        lastSavedProgressRef.current = scrollProgress;
      }
      onPreviousChapter?.();
    }
  }, [hasPreviousChapter, onPreviousChapter, isIncognitoMode, scrollProgress, workId, chapterID, progressDAO]);

  const focused = useIsFocused();
  // Else Android spends the first arrow or space on finding a view for the focus.
  useEffect(() => {
    if (IS_ANDROID_TABLET && webViewReady && focused) webViewRef.current?.requestFocus();
  }, [webViewReady, focused]);
  // A key that is held comes about 20 times a second: small steps, without starting a movement
  // anew each time.
  const scroll = payload => held =>
    sendWebViewCommand('scrollBy', held ? { pages: payload.pages / 4, held } : payload);
  const page = { pages: 0.88 };
  const pageBack = { pages: -0.88 };
  useKeyCommands(
    [
      { input: ' ', title: t('keys_page_down'), run: scroll(page) },
      { input: ' ', shift: true, title: t('keys_page_up'), run: scroll(pageBack) },
      { input: 'pageDown', run: scroll(page) },
      { input: 'pageUp', run: scroll(pageBack) },
      { input: 'right', run: scroll(page) },
      { input: 'left', run: scroll(pageBack) },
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
    if (isIncognitoMode || movedInRef.current !== chapterKey) return undefined;
    return progressDAO.set(workId, chapterID, currentProgressRef.current, anchorRef.current);
  });

  const injectedJavaScript = `
    ${positionScript(chapterKey)}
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
          const contentHeight = document.body.scrollHeight;
          const scrollViewHeight = window.innerHeight;
          const maxScroll = Math.max(0, contentHeight - scrollViewHeight);
          document.documentElement.scrollTop = message.payload.progress * maxScroll;
          webViewLog('WebView: Scrolled to progress ' + message.payload.progress);
          break;
        case 'scrollBy': {
          // By parts of the window, or to one end of the chapter.
          tdmReaderScrolls();
          const { pages, end, held } = message.payload;
          const top = end === 'top' ? 0 : end === 'bottom' ? document.body.scrollHeight : window.scrollY + pages * window.innerHeight;
          const calm = held || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          window.scrollTo({ top, behavior: calm ? 'auto' : 'smooth' });
          break;
        }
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
    document.body.style.padding = '20px';
    document.body.style.paddingBottom = '120px';
    ${lineJs(textScale)}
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
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'scroll',
            key: TDM_CHAPTER_KEY,
            progress: position.progress,
            anchor: position.anchor,
          }));
        }
      }, 50);
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    tdmOnSettled = handleScroll;

    // Handle tap events and send to RN
    document.addEventListener('click', (e) => {
      if (e.target.closest('summary')) return;
      if (!['A', 'BUTTON', 'INPUT'].includes(e.target.tagName)) {
        e.preventDefault();
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'tap' }));
        }
      }
    });

    // Handle pull-to-refresh/next-chapter gesture
    const PULL_THRESHOLD = ${PULL_THRESHOLD};
    let touchStartY = 0;
    let isPulling = false;
    let currentPullDistance = 0;

    document.addEventListener('touchstart', (e) => {
      tdmUserTookOver();
      touchStartY = e.touches[0].clientY;
      isPulling = false;
      document.body.style.transition = 'none';
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      const isAtBottom = window.scrollY + window.innerHeight >= document.body.scrollHeight - 5;
      if (!isAtBottom) return;

      const touchCurrentY = e.touches[0].clientY;
      const deltaY = touchStartY - touchCurrentY;

      if (deltaY > 0) {
        e.preventDefault();
        isPulling = true;
        currentPullDistance = deltaY;
        const elasticDistance = currentPullDistance * 0.4;
        document.body.style.transform = \`translateY(-\${elasticDistance}px)\`;
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pull', distance: currentPullDistance }));
        }
      }
    }, { passive: false });

    document.addEventListener('touchend', (e) => {
      if (isPulling) {
        document.body.style.transition = 'transform 0.25s ease-out';
        document.body.style.transform = 'translateY(0px)';
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pullEnd', distance: currentPullDistance }));
        }
      }
      isPulling = false;
      currentPullDistance = 0;
    });

    // Indicate that initial JavaScript has been injected and WebView is ready for commands
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'webview-ready', key: TDM_CHAPTER_KEY }));
    }
    true;
  `;

  const renderPanelButton = (side, what, icon, label) => {
    const open = panels[side].what === what && panels[side].where !== 'away';
    return (
      <TouchableOpacity
        style={styles.topBarButton}
        hitSlop={HIT_SLOP}
        onPress={() => panels.toggle(side, what)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
      >
        <Icon name={icon} size={22} color={open ? currentTheme.primaryColor : currentTheme.iconColor} />
      </TouchableOpacity>
    );
  };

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
      pointerEvents={barsVisible ? 'auto' : 'none'}
      onLayout={({ nativeEvent }) => setTopBarHeight(nativeEvent.layout.height)}
    >
      <Fragment key={textScale}>
      <View style={[styles.topBarSide, IS_TABLET && styles.topBarSideTablet]}>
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
      <View style={[styles.topBarSide, IS_TABLET && styles.topBarSideTablet, styles.topBarActions]}>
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

  const renderBottomBar = () => (
    <Animated.View
      style={[
        styles.bottomBar,
        {
          opacity: fadeAnim,
          paddingBottom: bottomBarPadding,
          backgroundColor: currentTheme.backgroundColor,
          borderTopColor: currentTheme.borderColor,
        },
        IS_TABLET && styles.bottomBarTablet,
      ]}
      pointerEvents={barsVisible ? 'auto' : 'none'}
    >
      <Fragment key={textScale}>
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
      </Fragment>
    </Animated.View>
  );

  const renderPullIndicator = () => {
    if (!hasNextChapter || pullDistance <= 0) return null;

    const progress = Math.min(pullDistance / PULL_THRESHOLD, 1);
    const opacity = Math.min(1, pullDistance / (PULL_THRESHOLD * 0.5));

    return (
      <View
        style={[styles.pullContainer, { opacity, bottom: barsVisible ? bottomBarHeight : insets.bottom }]}
        pointerEvents="none"
      >
        <PullIndicator progress={progress} theme={currentTheme} />
        <Text style={[styles.pullText, { color: currentTheme.textColor }]}>
          {progress < 1
            ? t('reader_pull_up_next')
            : t('reader_release_next')}
        </Text>
      </View>
    );
  };

  const comments = (
    <CommentsScreen
      panel={IS_TABLET}
      setCommentsVisible={IS_TABLET ? () => panels.close('right') : setCommentsVisible}
      currentTheme={currentTheme}
      singleChapter={totalChapters < 2}
      workOrChapterId={chapterID || workId}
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
        {...(IS_ANDROID_TABLET && hiddenFromScreenReader([panels.left.where, panels.right.where].includes('over')))}
      >
        <StatusBar
          barStyle={currentTheme.name === 'light' ? 'dark-content' : 'light-content'}
          backgroundColor={currentTheme.backgroundColor}
        />

        <WebView
          ref={webViewRef}
          contentMode={WEB_CONTENT_MODE}
          textZoom={Platform.OS === 'android' ? Math.round(textScale * 100) : undefined}
          originWhitelist={['*']}
          allowFileAccess={true}
          source={{ html: modifiedHtmlContent || `<p>${t('reader_error_fallback')}</p>` }}
          style={styles.webView}
          containerStyle={screenReader ? { marginTop: topBarHeight, marginBottom: bottomBarHeight } : undefined}
          injectedJavaScript={IS_MAC ? macClickScript + injectedJavaScript : injectedJavaScript}
          onMessage={handleMessage}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          onOpenWindow={(syntheticEvent) => openExternal(syntheticEvent.nativeEvent.targetUrl)}
          onShouldStartLoadWithRequest={(req) => {
            const url = req.url ?? '';
            if (url === 'about:blank' || url.startsWith('about:blank#')) return true;
            // Only a link the reader tapped opens: not a subframe's load and, on iOS,
            // which reports it, not a navigation the page started by itself.
            if (req.isTopFrame === false) return false;
            if (Platform.OS === 'ios' && req.navigationType !== 'click') return false;
            openExternal(url);
            return false;
          }}
        />
        {renderPullIndicator()}
        {renderTopBar()}
        {renderBottomBar()}
        {translation.overlay}

        {IS_TABLET ? null : (
          <Modal
            transparent={false}
            visible={commentsVisible}
            statusBarTranslucent={EDGE_TO_EDGE}
            navigationBarTranslucent={EDGE_TO_EDGE}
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
  // Three buttons.
  topBarSideTablet: {
    width: 120,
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
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 6,
    paddingHorizontal: 8,
    borderTopWidth: hairline,
  },
  bottomBarTablet: {
    justifyContent: 'center',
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
  pullContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    // Fits the page's own bottom padding, so it does not cover the last lines.
    height: 92,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pullIndicatorContainer: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pullIndicatorIcon: {
    position: 'absolute',
  },
  pullText: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '500',
  },
});

export default ChapterReader;
