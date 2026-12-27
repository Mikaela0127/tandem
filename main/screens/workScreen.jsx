import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  FlatList,
  Linking,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../components/common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import BookDetailsModal from '../components/Library/BookDetailsModal';
import { fetchWorkFromWorkID } from '../web/worksScreen/fetchWork';
import { onlyChapterId } from '../storage/chapterIds';
import { fetchChapterWithTheme } from '../web/worksScreen/fetchChapter';
import sendKudo from '../web/other/kudoRequest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_CATEGORY, loadCategories } from '../storage/categories';
import CategorySelectionModal from '../components/WorkScreen/CategorySelectionModal';
import Popover from '../components/common/Popover';
import { confirmRemoval } from '../components/WorkScreen/confirmRemoval';
import { markForLater } from '../web/other/markedLater';
import Toast from 'react-native-toast-message';
import { Ao3Refusal } from '../web/other/ao3Answer';
import { bookmark } from '../web/other/bookmarks';
import { askBookmarkVisibility } from '../web/other/bookmarkVisibility';
import { normalizeWorkData } from '../storage/dao/WorkDAO';
import { getJsonSettings, updateJsonSettings } from '../storage/jsonSettings';
import { normalizeChapterOrder, orderChapters } from '../utils/chapterOrder';
import { processQueue } from '../downloads/DownloadManager';
import {
  addToDownloadQueue,
  forgetDownloads,
  forgetFailedDownloads,
  getDownloadQueue,
} from '../downloads/DownloadQueue';
import { deleteDownloaded, isDownloaded } from '../downloads/Downloader';
import { WorkDescription } from '../components/WorkScreen/DescriptionComponent';
import WorkDetails, { useDetailTranslations } from '../components/WorkScreen/WorkDetails';
import ChapterScroll from '../components/WorkScreen/ChapterScroll';
import FourSquare from '../components/common/FourSquare';
import { exportWork } from '../web/download/exportWork';
import { RateLimitedError } from '../web/ao3Pace';
import { noticeUnlessShown, showPauseNotice } from '../web/pauseNotice';
import { backdropColor, dialogShadow, hairline, mono, radius } from '../utils/tokens';
import { nextUp, READ_AT } from '../utils/readingProgress';
import { factLines, hasProfile } from '../utils/workFacts';
import { onChapterOpened, onProgressSaved } from '../storage/dao/ProgressDAO';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../utils/dates';
import { column, IS_TABLET } from '../utils/tablet';
import { saveAs } from '../utils/saveAs';
import { PAGE_PADDING, useWideLayout } from '../utils/wideLayout';
import { useContentWidth } from '../utils/shell';
import { useDialogInsets } from '../utils/dialogInsets';
import { useStillHere } from '../utils/useStillHere';
import { StackActions, useFocusEffect, useNavigation } from '@react-navigation/native';
import { WholeWorkDialog, WholeWorkStrip, useWholeWork } from './translation/WholeWorkPanel';
import {
  ASKED_PROBLEM_KEYS,
  prepareAsked,
  ResultAttribution,
  ResultTitle,
  showsResult,
  useResultTranslation,
  workLanguage,
} from './translation/resultTranslation';
import { loadReaderPrefs } from '../translation/readerPrefs';
import { loadTranslationSettings } from '../translation/configStore';
import { fitsWithOriginal } from '../translation/chapterName';
import { resultsRevision, useChapterTitle } from '../components/WorkScreen/useChapterTitle';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import InAppBrowser from '../utils/inAppBrowser';

const NATIVE_DOWNLOAD_FORMATS = ['azw3', 'epub', 'mobi', 'pdf', 'html'];

// Under the work the heading of the chapters is a row of their list: see ChapterScroll.
const CHAPTERS_HEADING = { id: 'heading' };

// A chapter's title in its one-line row: the translation with the original after it, or
// the translation alone when both do not fit. `title`: what useChapterTitle returned.
const ChapterTitle = ({ name, title, translate, reservedWidth, style }) => {
  if (!title) {
    return (
      <Text numberOfLines={1} style={style}>
        {name}
      </Text>
    );
  }
  const { shown, original, numbered } = title;
  const withOriginal =
    !numbered &&
    fitsWithOriginal(shown, original, {
      width: translate.width - reservedWidth,
      fontSize: 16 * translate.fontScale,
      originalFontSize: 12 * translate.fontScale,
    });
  return (
    <Text numberOfLines={1} style={style}>
      {shown}
      {withOriginal ? <Text style={styles.chapterOriginal}>{` ${original}`}</Text> : null}
    </Text>
  );
};

const ChapterItem = React.memo(
  ({ chapter, index, currentTheme, onPress, showDate, translated, translate, fontScale }) => {
    const { t } = useTranslation();
    const [isInQueue, setIsInQueue] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    const [isDownloadedFile, setIsDownloadedFile] = useState(false);
    const [showDelete, setShowDelete] = useState(false);
    const isMounted = useRef(true);
    const name = chapter.name || `Chapter ${index + 1}`;
    const title = useChapterTitle(name, translate);

    const hasProgress =
      chapter.progress !== undefined && chapter.progress !== null;
    const isRead = hasProgress && chapter.progress >= READ_AT;

    const dateText = chapter.date || '';
    const progressText = hasProgress
      ? `${(chapter.progress * 100).toFixed(0)}%`
      : '';

    const dateLine = dateText ? formatAO3Date(parseInt(dateText, 10)) : '';

    useEffect(() => {
      isMounted.current = true;
      const checkStatus = async () => {
        if (!chapter.workId || !chapter.id) return;
        const queue = await getDownloadQueue();
        const failedJson = await AsyncStorage.getItem('failedDownloads');
        const failedList = failedJson ? JSON.parse(failedJson) : [];
        const exists = await isDownloaded(chapter.workId, chapter.id);

        if (isMounted.current) {
          setIsInQueue(
            queue.some(q => String(q.chapterId) === String(chapter.id)),
          );
          setHasFailed(
            failedList.some(f => String(f.chapterId) === String(chapter.id)),
          );
          setIsDownloadedFile(exists);
        }
      };
      checkStatus();

      const qSub = DeviceEventEmitter.addListener('queue_updated', q => {
        if (isMounted.current) {
          setIsInQueue(
            q.some(item => String(item.chapterId) === String(chapter.id)),
          );
        }
      });

      const fSub = DeviceEventEmitter.addListener('failures_updated', f => {
        if (isMounted.current) {
          setHasFailed(
            f.some(item => String(item.chapterId) === String(chapter.id)),
          );
        }
      });

      const cSub = DeviceEventEmitter.addListener(
        'download_completed',
        data => {
          if (
            isMounted.current &&
            String(data.chapterId) === String(chapter.id)
          ) {
            setIsInQueue(false);
            setIsDownloadedFile(data.success);
            if (!data.success) setHasFailed(true);
          }
        },
      );

      const rSub = DeviceEventEmitter.addListener('chapter_deleted', data => {
        if (
          isMounted.current &&
          String(data.chapterId) === String(chapter.id)
        ) {
          setIsInQueue(false);
          setIsDownloadedFile(!data.success);
          if (!data.success) setHasFailed(true);
        }
      });

      return () => {
        isMounted.current = false;
        qSub.remove();
        fSub.remove();
        cSub.remove();
        rSub.remove();
      };
    }, [chapter.id, chapter.workId]);

    const deleteDownload = async () => {
      try {
        setIsInQueue(true);
        await deleteDownloaded(chapter.workId, chapter.id);
        setIsDownloadedFile(false);
        setShowDelete(false);
      } catch (error) {
        Toast.show({
          type: 'error',
          text1: t('screen_work_toast_error_deleting'),
          text2: error.message,
        });
      } finally {
        if (isMounted.current) setIsInQueue(false);
      }
    };

    const handleDownloadPress = async () => {
      if (isInQueue) return;
      if (isDownloadedFile) {
        if (showDelete) {
          await deleteDownload();
        } else {
          setShowDelete(true);
          setTimeout(() => {
            if (isMounted.current) setShowDelete(false);
          }, 3000);
        }
        return;
      }

      setIsInQueue(true);
      const queued = await addToDownloadQueue({
        workId: chapter.workId,
        chapterId: chapter.id,
      });
      if (!queued) {
        // The phone is too full to note it down.
        setIsInQueue(false);
        return;
      }
      // Only now: it is on one of the lists at any time.
      if (hasFailed) {
        await forgetFailedDownloads(chapter.id);
        setHasFailed(false);
      }
      processQueue();
    };

    const renderDownloadIcon = () => {
      if (isInQueue)
        return (
          <ActivityIndicator size="small" color={currentTheme.primaryColor} />
        );
      if (isDownloadedFile && showDelete)
        return (
          <Icon
            name="delete"
            size={24}
            color={currentTheme.warningTextColor}
          />
        );
      if (isDownloadedFile)
        return (
          <Icon
            name="download-done"
            size={20}
            color={currentTheme.secondaryTextColor}
          />
        );
      if (hasFailed)
        return <Icon name="error-outline" size={24} color={currentTheme.warningTextColor} />;
      return (
        <Icon
          name="download"
          size={24}
          color={currentTheme.secondaryTextColor}
        />
      );
    };

    // In the order of renderDownloadIcon. Null: neither downloaded nor on its way.
    const downloadState = isInQueue
      ? t('general_downloading')
      : isDownloadedFile
      ? t('general_downloaded')
      : hasFailed
      ? t('general_download_failed')
      : null;
    const rowLabel = [
      title ? `${title.shown}, ${title.original}` : name,
      showDate && dateLine,
      translated && t('whole_work_chapter_translated'),
      isRead ? t('screen_work_chapter_read') : progressText,
      downloadState,
    ]
      .filter(Boolean)
      .join(', ');
    // Never undefined: Android keeps the last actions when the prop goes away.
    const rowActions = isInQueue
      ? []
      : isDownloadedFile
      ? [{ name: 'delete', label: t('general_delete_download') }]
      : [{ name: 'download', label: t('screen_work_download') }];
    const handleRowAction = event => {
      if (isInQueue) return;
      switch (event.nativeEvent.actionName) {
        case 'download':
          if (!isDownloadedFile) handleDownloadPress();
          break;
        // Picked by name from a menu, so without the button's second tap within 3 s.
        case 'delete':
          if (isDownloadedFile) deleteDownload();
          break;
      }
    };

    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={rowLabel}
        accessibilityActions={rowActions}
        onAccessibilityAction={handleRowAction}
        style={[
          styles.chapterItem,
          {
            borderBottomColor: currentTheme.borderColor,
            borderBottomWidth: hairline,
            minHeight: showDate ? 72 : 56,
          },
        ]}
        onPress={onPress}
      >
        <View style={styles.chapterContent}>
          <ChapterTitle
            name={name}
            title={title}
            translate={translate}
            // The row's padding and icons, the "translated" mark and the progress.
            reservedWidth={80 + (translated ? 22 : 0) + (hasProgress ? 8 + 35 * fontScale : 0)}
            style={[
              styles.chapterTitle,
              {
                color: isRead
                  ? currentTheme.secondaryTextColor
                  : currentTheme.textColor,
              },
            ]}
          />
          {showDate && (
            <Text
              numberOfLines={1}
              style={[
                styles.chapterDate,
                { color: currentTheme.secondaryTextColor },
              ]}
            >
              {dateLine || ' '}
            </Text>
          )}
        </View>

        <View style={styles.rightActionContainer}>
          {translated ? (
            <Icon
              name="translate"
              size={16}
              color={currentTheme.secondaryTextColor}
              style={styles.translatedMark}
            />
          ) : null}
          {hasProgress && (
            <Text
              style={[
                styles.progressRight,
                { color: isRead ? currentTheme.secondaryTextColor : currentTheme.primaryColor },
              ]}
            >
              {isRead ? t('screen_work_chapter_read') : progressText}
            </Text>
          )}

          <TouchableOpacity
            hitSlop={{ top: 20, bottom: 20, left: 10, right: 10 }}
            onPress={handleDownloadPress}
            disabled={isInQueue}
            accessibilityRole="button"
            accessibilityLabel={
              isDownloadedFile && showDelete && !isInQueue
                ? t('general_delete_download')
                : downloadState ?? t('screen_work_download')
            }
            accessibilityState={{ busy: isInQueue }}
            style={styles.downloadIconWrapper}
          >
            {renderDownloadIcon()}
          </TouchableOpacity>

        </View>
      </TouchableOpacity>
    );
  },
);

// The menus of the header: beside their button on a tablet, in the corner under it on a phone.
const WorkMenu = ({ visible, onClose, onDismiss, anchorRef, room, theme, children }) =>
  IS_TABLET ? (
    <Popover
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      anchorRef={anchorRef}
      width={280}
      theme={theme}
    >
      {children}
    </Popover>
  ) : (
    <Modal
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
      onDismiss={onDismiss}
      animationType="fade"
    >
      <Pressable
        style={[styles.menuOverlay, room]}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
        onAccessibilityEscape={onClose}
      >
        <View
          style={[
            styles.menuContainer,
            { backgroundColor: theme.cardBackground, borderColor: theme.borderColor },
          ]}
        >
          <ScrollView style={styles.dialogScroll}>{children}</ScrollView>
        </View>
      </Pressable>
    </Modal>
  );

const ChapterInfoScreen = ({ route }) => {
  const {
    workId,
    currentTheme,
    libraryDAO,
    workDAO,
    setScreens,
    settingsDAO,
    historyDAO,
    progressDAO,
    loadChapter,
    kudoHistoryDAO,
    openTagSearch,
    url,
    chapterDAO,
  } = route.params;

  const navigation = useNavigation();
  const stillHere = useStillHere();

  const { t } = useTranslation();
  const [work, setWork] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [wholeWorkVisible, setWholeWorkVisible] = useState(false);
  const chapterIds = useMemo(() => chapters.map(c => String(c.id ?? '')).filter(Boolean), [chapters]);
  const wholeWork = useWholeWork(workId);
  const reloadWholeWork = wholeWork.reload;
  // The reader may have translated chapters, or changed the target, since this page
  // was last shown.
  useFocusEffect(
    useCallback(() => {
      reloadWholeWork();
    }, [reloadWholeWork]),
  );
  // Translating this page (translation design 11.2). 'auto' follows "Translate search
  // results"; the menu turns it on for this page alone, or off to read the original.
  const [results, setResults] = useState({ on: false, summaries: true, revision: '' });
  const [screenMode, setScreenMode] = useState('auto');
  // Counts the times the reader asked, so that asking again after a failure does.
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      Promise.all([loadReaderPrefs(), loadTranslationSettings()])
        .then(([prefs, settings]) => {
          if (!live) return;
          const next = {
            on: prefs.translateResults,
            summaries: prefs.resultsScope === 'titles_summaries',
            // What a translation shown here depends on, beyond the switch.
            revision: resultsRevision(prefs, settings),
          };
          setResults(p => (JSON.stringify(p) === JSON.stringify(next) ? p : next));
        })
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, []),
  );
  const workLang = workLanguage(work);
  const asked = screenMode === 'on' ? attempt : 0;
  const translating = workLang !== 'zh' && (asked > 0 || (screenMode === 'auto' && results.on));
  const wantSummary = asked > 0 || results.summaries;
  const pageTranslation = useResultTranslation(translating ? work : null, {
    summary: wantSummary,
    asked,
    revision: results.revision,
  });
  const pageMadeBy = pageTranslation.madeBy.join('\n');
  const titleDone = pageTranslation.title != null;
  const [chaptersFailed, setChaptersFailed] = useState(false);
  // The menu offers the original once the page is translated, or on its way after the
  // reader asked; a failure offers translating again.
  const pageTranslated =
    translating &&
    (asked > 0
      ? !pageTranslation.failed && !chaptersFailed
      : titleDone && (!wantSummary || !work?.description?.trim() || pageTranslation.summary != null));
  // Who made the chapter titles' translations, for the credit under the header.
  const [chaptersMadeBy, setChaptersMadeBy] = useState([]);
  const addMadeBy = useCallback(id => setChaptersMadeBy(p => (p.includes(id) ? p : [...p, id])), []);
  const addFailed = useCallback(() => setChaptersFailed(true), []);
  useEffect(() => setChaptersMadeBy([]), [translating, results.revision]);
  // Asking covers the provider and language of that moment: with another one, nothing
  // more is sent until the reader asks again.
  const revisionRef = useRef('');
  useEffect(() => {
    if (revisionRef.current && revisionRef.current !== results.revision) {
      setScreenMode(mode => (mode === 'on' ? 'auto' : mode));
    }
    revisionRef.current = results.revision;
  }, [results.revision]);
  useEffect(() => setChaptersFailed(false), [translating, asked]);
  const pageWidth = useContentWidth();
  // On a wide tablet page the work stands at the left, its chapters beside it.
  const { workDetails: detailsWidth } = useWideLayout();
  const beside = detailsWidth > 0;
  // Its tags are looked up again each time the reader comes back, and with each refresh: by then
  // the settings or the glossary may be others, or a provider that failed may answer.
  const [lookUp, setLookUp] = useState(0);
  const lookUpAgain = useCallback(() => setLookUp(n => n + 1), []);
  useFocusEffect(lookUpAgain);
  const detailTranslations = useDetailTranslations(work, !beside, lookUp);
  // Of the list of chapters.
  const width = Math.min(pageWidth - detailsWidth, column?.maxWidth ?? pageWidth);
  const fontScale = PixelRatio.getFontScale();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const dialogInsets = useDialogInsets();
  const libraryButton = useRef(null);
  const downloadButton = useRef(null);
  const moreButton = useRef(null);
  const menuRoom = {
    // Under the status bar iOS blurs what scrolls, here the menu's upper corners.
    paddingTop: Math.max(50, dialogInsets.top),
    paddingLeft: 16 + dialogInsets.left,
    paddingRight: 16 + dialogInsets.right,
    paddingBottom: Math.max(16, dialogInsets.bottom),
  };
  // AO3's own "Chapter N" follows the rest of the page: not where nothing can be sent.
  const numbered = asked > 0 || titleDone;
  const numberedRef = useRef();
  numberedRef.current = numbered;
  const chapterTranslate = useMemo(
    () =>
      translating
        ? {
            language: work?.language,
            asked,
            revision: results.revision,
            numbered,
            width,
            fontScale,
            onMadeBy: addMadeBy,
            onFailed: addFailed,
          }
        : null,
    [translating, work?.language, asked, results.revision, numbered, width, fontScale, addMadeBy, addFailed],
  );
  const translateFailed = translating && (pageTranslation.failed || chaptersFailed);
  useEffect(() => {
    if (translateFailed) showToast(t('translation_ask_failed'));
  }, [translateFailed]);
  const handleTranslateScreen = async () => {
    setMenuVisible(false);
    if (pageTranslated) {
      setScreenMode('off');
      return;
    }
    // Back to what the setting shows.
    if (screenMode === 'off' && results.on) {
      setScreenMode('auto');
      return;
    }
    let problem;
    try {
      problem = await prepareAsked(workLang);
    } catch {
      showToast(t('translation_ask_failed'));
      return;
    }
    if (problem) {
      showToast(t(ASKED_PROBLEM_KEYS[problem]));
      return;
    }
    setAttempt(n => n + 1);
    setScreenMode('on');
  };
  const [chapterProgress, setChapterProgress] = useState({});
  // Ids of the chapters that were read, the one read last first.
  const [readOrder, setReadOrder] = useState([]);
  // What the reader opens and saves while it covers this page waits until the page is back.
  const openedRef = useRef([]);
  const savedProgressRef = useRef({});
  const applySavedProgress = useCallback(() => {
    const opened = openedRef.current;
    if (opened.length) {
      openedRef.current = [];
      setReadOrder(order => [...opened, ...order]);
    }
    const saved = savedProgressRef.current;
    if (!Object.keys(saved).length) return;
    savedProgressRef.current = {};
    setChapterProgress(p => ({ ...p, ...saved }));
  }, []);
  useFocusEffect(applySavedProgress);
  useEffect(
    () =>
      onProgressSaved(save => {
        if (String(save.workId) !== String(workId)) return;
        savedProgressRef.current[save.chapterID] = save.progress;
        if (navigation.isFocused()) applySavedProgress();
      }),
    [workId, navigation, applySavedProgress],
  );
  useEffect(
    () =>
      onChapterOpened(opened => {
        if (String(opened.workId) !== String(workId)) return;
        openedRef.current.unshift(opened.chapterID);
        if (navigation.isFocused()) applySavedProgress();
      }),
    [workId, navigation, applySavedProgress],
  );
  const upNext = useMemo(
    () => nextUp(chapters, chapterProgress, readOrder),
    [chapters, chapterProgress, readOrder],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [allTagsVisible, setAllTagsVisible] = useState(false);
  const [inLibrary, setInLibrary] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);
  const [isLoadingContinue, setIsLoadingContinue] = useState(false);
  const [categories, setCategories] = useState([DEFAULT_CATEGORY]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categoryAction, setCategoryAction] = useState(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [downloadMenuVisible, setDownloadMenuVisible] = useState(false);
  const [nativeDownloadModalVisible, setNativeDownloadModalVisible] =
    useState(false);
  const [nativeDownloadingFormat, setNativeDownloadingFormat] = useState(null);
  // Set before the re-render that disables the buttons, so a double tap exports once.
  const exportingRef = useRef(false);
  const formatsClosedRef = useRef(null);
  const goneRef = useRef(false);
  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      formatsClosedRef.current?.();
    };
  }, []);
  const [showDate, setShowDate] = useState(false);
  const [chapterOrder, setChapterOrder] = useState('newest');
  const orderedChapters = useMemo(() => orderChapters(chapters, chapterOrder), [chapters, chapterOrder]);
  const headedChapters = useMemo(() => [CHAPTERS_HEADING, ...orderedChapters], [orderedChapters]);
  // Set once the reader taps, so settings still loading do not undo the choice.
  const orderChosenRef = useRef(false);
  const toggleChapterOrder = useCallback(() => {
    const next = chapterOrder === 'newest' ? 'oldest' : 'newest';
    orderChosenRef.current = true;
    setChapterOrder(next);
    updateJsonSettings({ chapterOrder: next });
  }, [chapterOrder]);
  const [loadChapterRef, setLoadChapterRef] = useState(loadChapter);

  const [jsonSettings, setJsonSettings] = useState();

  const showToast = (message, type = 'error') => {
    Toast.show({
      type: type,
      text1: type === 'success' ? t('general_success') : t('general_error'),
      text2: message,
      position: 'bottom',
      bottomOffset: 80,
    });
  };
  useEffect(() => {
    loadCategories().then(setCategories);
    getJsonSettings().then(settings => {
      if (settings?.showChapterDate !== undefined) {
        setShowDate(settings.showChapterDate);
      }
      if (!orderChosenRef.current) setChapterOrder(normalizeChapterOrder(settings?.chapterOrder));
      setJsonSettings(settings);
    });
  }, []);

  const showCategorySelection = async (action = 'add') => {
    if (action === 'remove') {
      if (!(await confirmRemoval(t))) return;
      await libraryDAO.remove(workId);
      setInLibrary(false);
      showToast(t('screen_work_toast_removed_from_library'), 'success');
      return;
    }

    if (categories.length === 1) {
      await addToLibrary(categories[0]);
      return;
    }

    setCategoryAction('add');
    setShowCategoryModal(true);
  };

  const handleCategorySelect = async collection => {
    setShowCategoryModal(false);
    await addToLibrary(collection);
  };

  const addToLibrary = async collection => {
    try {
      const existingWork = await workDAO.get(workId);
      if (!existingWork) {
        await workDAO.add(normalizeWorkData(work));
      }

      await libraryDAO.add(workId, collection);

      setInLibrary(true);
      const message =
        collection !== DEFAULT_CATEGORY
          ? t('screen_work_toast_added_to_library_in_collection', {
              collection,
            })
          : t('screen_work_toast_added_to_library');
      showToast(message, 'success');
    } catch (error) {
      console.error('Error adding to library:', error);
      showToast(t('screen_work_toast_failed_to_add_to_library'));
    }
  };

  useEffect(() => {
    loadWorkData();
  }, [workId]);

  // Once the work is read: that can give its first chapter another id (keepOnlyChapter), also for its
  // mark that it is translated.
  const loadPlaces = useCallback(async () => {
    reloadWholeWork();
    const [places, readBefore] = await Promise.all([
      progressDAO.getProgressList(workId),
      progressDAO.getReadOrder(workId),
    ]);
    const saved = Object.fromEntries(places.map(({ chapterID, progress }) => [chapterID, progress]));
    // Positions saved and chapters opened while this loaded are newer than the lists.
    setChapterProgress(p => ({ ...saved, ...p }));
    setReadOrder(order => [...order, ...readBefore]);
  }, [progressDAO, workId, reloadWholeWork]);

  // An update while this page is open can give the only chapter another id: its place, its text and its
  // translation are under that one then.
  useEffect(() => {
    if (!chapters.some(({ id }) => id === onlyChapterId(workId))) return undefined;
    const sub = DeviceEventEmitter.addListener('chapters_named', async named => {
      if (String(named.workId) !== String(workId)) return;
      const stored = await chapterDAO.getChaptersForWork(workId);
      await loadPlaces();
      setChapters(stored);
    });
    return () => sub.remove();
  }, [workId, chapters, chapterDAO, loadPlaces]);

  const loadWorkData = async () => {
    let shown = false;
    try {
      setLoading(true);
      setError(null);

      const chapterUrlMatch = url ? url.match(/\/chapters\/(\d+)/) : null;
      const stored = chapterUrlMatch && (await workDAO.get(workId));
      let workData = await fetchWorkFromWorkID(workId, workDAO, chapterDAO);

      if (!workData) throw new Error(`No data for work ${workId}`);
      await loadPlaces();

      setWork(workData);
      setChapters(workData.chapters);
      shown = true;

      const hasLoadChapterIndex = typeof loadChapter === 'number';
      const hasUrlTrigger = !!chapterUrlMatch;

      if (
        (hasLoadChapterIndex &&
          workData.chapters &&
          workData.chapters[loadChapter]) ||
        hasUrlTrigger
      ) {
        let actualIndex = -1;

        if (hasLoadChapterIndex) {
          actualIndex = loadChapter;
        } else if (hasUrlTrigger) {
          const isAsked = ch => String(ch.id) === chapterUrlMatch[1];
          actualIndex = workData.chapters.findIndex(isAsked);
          if (actualIndex < 0 && stored) {
            // It can have been posted since the work was stored.
            let newer;
            try {
              newer = await fetchWorkFromWorkID(workId, workDAO, chapterDAO, true, false, false, { rethrow: true });
              if (!newer) throw new Error(`No data for work ${workId}`);
            } catch (err) {
              // An only chapter has an id of its own, so this can well be the one.
              if (workData.chapters.length > 1) throw err;
              return;
            }
            await loadPlaces();
            workData = newer;
            setWork(workData);
            setChapters(workData.chapters);
            actualIndex = workData.chapters.findIndex(isAsked);
          }
          if (actualIndex < 0 && workData.chapters.length > 1) throw new Error('No such chapter');
        }

        const chapterToLoad = workData.chapters[actualIndex];
        if (chapterToLoad && actualIndex !== 0) {
          if (!(await stillHere())) return;

          const chapterContent = await fetchChapterWithTheme(
            workId,
            chapterToLoad.id,
            currentTheme,
            settingsDAO,
          );

          // Else the work would take the place of the page on top, which can be the home page.
          if (!(await stillHere())) return;

          if (chapterContent) {
            const initialChapterData = {
              workId: workId,
              workTitle: workData.title,
              chapterId: chapterToLoad.id,
              chapterTitle: chapterToLoad.name,
              htmlContent: chapterContent,
              chapterIndex: actualIndex,
              hasNextChapter: actualIndex < workData.chapters.length - 1,
              hasPreviousChapter: actualIndex > 0,
            };

            const chapterListForNav = workData.chapters.map(c => ({
              id: c.id,
              title: c.name,
            }));

            navigation.dispatch(
              StackActions.replace('Work', {
                workId,
                currentTheme,
                libraryDAO,
                workDAO,
                settingsDAO,
                historyDAO,
                progressDAO,
                kudoHistoryDAO,
                openTagSearch,
                chapterDAO,
                loadChapter: null,
                url: null,
              }),
            );

            navigation.dispatch(
              StackActions.push('Reader', {
                initialChapterData,
                currentTheme,
                chapterList: chapterListForNav,
                settingsDAO,
                historyDAO,
                progressDAO,
                libraryDAO,
                chapterDAO,
                kudoHistoryDAO,
                workDAO,
                // For the setting, which the reader reads itself (useCurrentTitles).
                chapterTitles: workLanguage(workData) === 'zh' ? null : {
                  title: workData.title,
                  language: workData.language,
                  asked: 0,
                  revision: '',
                  numbered: numberedRef.current,
                },
              }),
            );

            return;
          }
          throw new Error('No chapter');
        }
      }
    } catch (err) {
      console.error('Error loading work data:', err);
      if (err instanceof RateLimitedError) noticeUnlessShown(err);
      // The work is there, without the chapter that was asked for.
      else if (shown && (await stillHere())) showToast(t('screen_work_toast_failed_to_load_chapter'));
      if (!shown) setError(t('screen_work_toast_error_loading_work'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const checkLibraryStatus = async () => {
      try {
        const isInLib = await libraryDAO.isInLibrary(workId);
        setInLibrary(isInLib);
      } catch (error) {
        console.error('Error checking library status:', error);
      }
    };
    checkLibraryStatus();
  }, [workId, libraryDAO]);

  const handleAddToLibrary = useCallback(async () => {
    if (inLibrary) {
      await showCategorySelection('remove');
    } else {
      await showCategorySelection('add');
    }
  }, [inLibrary, workId, libraryDAO, work, categories]);

  const handleLike = useCallback(async () => {
    if (likeLoading) return;

    setLikeLoading(true);
    try {
      const success = await sendKudo(workId);
      if (success) {
        setLiked(true);

        const kudoEntry = {
          workId: workId,
          date: Date.now(),
        };
        await kudoHistoryDAO.add(kudoEntry);

        showToast(t('screen_work_toast_kudo_sent'), 'success');
      } else {
        showToast(t('screen_work_toast_failed_to_send_kudo'));
      }
    } catch (error) {
      console.error('Error sending kudo:', error);
      showToast(t('screen_work_toast_failed_to_send_kudo'));
      setLiked(false);
    } finally {
      setLikeLoading(false);
    }
  }, [workId, likeLoading, kudoHistoryDAO, t]);

  const handleOpenWebView = useCallback(() => {
    InAppBrowser.open('https://archiveofourown.org/works/' + workId, {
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
    });
    }, [workId, currentTheme]);

  // iOS cannot present the browser over a menu that is closing, so it waits for that.
  const openWebAfterMenuRef = useRef(false);
  const handleOpenWebFromMenu = () => {
    setMenuVisible(false);
    if (Platform.OS === 'ios') openWebAfterMenuRef.current = true;
    else handleOpenWebView();
  };
  const handleMenuDismissed = () => {
    if (!openWebAfterMenuRef.current) return;
    openWebAfterMenuRef.current = false;
    handleOpenWebView();
  };

  const handleBookmark = async () => {
    setMenuVisible(false);
    const choice = await askBookmarkVisibility();
    if (!choice) return;
    bookmark(work, choice)
      .then(() => {
        showToast(t('screen_work_toast_added_to_bookmarks'), 'success');
      })
      .catch(error => {
        // The notice of the pause is on show, and says when to try again.
        if (error instanceof RateLimitedError) return;
        showToast(error instanceof Ao3Refusal ? error.message : t('component_quick_actions_toast_bookmark_failed_title'));
      });
  };

  const handleMarkForLater = async () => {
    setMenuVisible(false);
    markForLater(work)
      .then(() => {
        showToast(t('screen_work_toast_marked_for_later'), 'success');
      })
      .catch(error => {
        if (error instanceof RateLimitedError) return;
        showToast(error instanceof Ao3Refusal ? error.message : t('component_quick_actions_toast_mark_later_failed_title'));
      });
  };

  // Of several chapters tapped while they load, the last one opens, and only once.
  const tappedRef = useRef(null);
  const handleChapterPress = useCallback(
    async (chapter, originalIndex, fromStart = false) => {
      tappedRef.current = chapter.id;
      try {
        const existingWork = await workDAO.get(workId);
        if (!existingWork) {
          await workDAO.add(work);
        }

        let chapterContent;
        chapterContent = await fetchChapterWithTheme(
          workId,
          chapter.id,
          currentTheme,
          settingsDAO,
        );

        if (!chapterContent) {
          showToast(t('screen_work_toast_failed_to_load_chapter'), 'error');
          return;
        }
        if (!(await stillHere()) || tappedRef.current !== chapter.id) return;
        tappedRef.current = null;

        const initialChapterData = {
          workId: workId,
          workTitle: work.title,
          chapterId: chapter.id,
          chapterTitle: chapter.name,
          htmlContent: chapterContent,
          chapterIndex: originalIndex,
          hasNextChapter: originalIndex < chapters.length - 1,
          hasPreviousChapter: originalIndex > 0,
          fromStart,
        };

        const chapterListForNav = chapters.map(c => ({
          id: c.id,
          title: c.name,
        }));

        navigation.push('Reader', {
          key: chapter.id,
          initialChapterData: initialChapterData,
          currentTheme: currentTheme,
          setScreens: setScreens,
          chapterList: chapterListForNav,
          settingsDAO: settingsDAO,
          historyDAO: historyDAO,
          progressDAO: progressDAO,
          libraryDAO: libraryDAO,
          chapterDAO: chapterDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          workDAO: workDAO,
          chapterTitles: chapterTranslate && {
            title: work.title,
            language: chapterTranslate.language,
            asked: chapterTranslate.asked,
            revision: chapterTranslate.revision,
            numbered: chapterTranslate.numbered,
          },
        });
      } catch (error) {
        console.error('Error opening chapter reader:', error);
        if (error instanceof RateLimitedError) noticeUnlessShown(error);
        else showToast(t('screen_work_toast_failed_to_load_chapter'));
      }
    },
    [
      workId,
      work,
      chapters,
      currentTheme,
      setScreens,
      settingsDAO,
      historyDAO,
      progressDAO,
      workDAO,
      chapterTranslate,
      stillHere,
      t,
    ],
  );

  function getTextForNb(nb) {
    switch (nb) {
      case 1:
        return t('screen_work_next_chapter');
      case -1:
        return t('screen_work_unread');
      case -2:
        return t('screen_work_all');
      default:
        return t('screen_work_next_x_chapters', { count: nb });
    }
  }

  const menuDownloadButton = nb => {
    return (
      <TouchableOpacity
        style={styles.menuItem}
        onPress={() => downloadNextChapters(nb)}
        key={nb}
        accessibilityRole="button"
        // Only the icon says that these download.
        accessibilityLabel={`${t('screen_work_download')}, ${getTextForNb(nb)}`}
      >
        <Icon name="download" size={20} color={currentTheme.textColor} />
        <Text style={[styles.menuItemText, { color: currentTheme.textColor }]}>
          {getTextForNb(nb)}
        </Text>
      </TouchableOpacity>
    );
  };

  const renderHeaderMenu = () => (
    <WorkMenu
      visible={menuVisible}
      onClose={() => setMenuVisible(false)}
      onDismiss={handleMenuDismissed}
      anchorRef={moreButton}
      room={menuRoom}
      theme={currentTheme}
    >
        <TouchableOpacity
          style={styles.menuItem}
          onPress={handleOpenWebFromMenu}
          accessibilityRole="link"
        >
          <Icon name="open-in-browser" size={20} color={currentTheme.textColor} />
          <Text style={[styles.menuItemText, { color: currentTheme.textColor }]}>
            {t('screen_work_open_in_web')}
          </Text>
        </TouchableOpacity>
        <View style={[styles.menuDivider, { backgroundColor: currentTheme.borderColor }]} />
        <TouchableOpacity style={styles.menuItem} onPress={handleBookmark} accessibilityRole="button">
          <Icon
            name="bookmark-add"
            size={20}
            color={currentTheme.textColor}
          />
          <Text
            style={[styles.menuItemText, { color: currentTheme.textColor }]}
          >
            {t('screen_work_bookmark')}
          </Text>
        </TouchableOpacity>

        <View
          style={[
            styles.menuDivider,
            { backgroundColor: currentTheme.borderColor },
          ]}
        />

        <TouchableOpacity
          style={styles.menuItem}
          onPress={handleMarkForLater}
          accessibilityRole="button"
        >
          <Icon name="watch-later" size={20} color={currentTheme.textColor} />
          <Text
            style={[styles.menuItemText, { color: currentTheme.textColor }]}
          >
            {t('screen_work_mark_for_later')}
          </Text>
        </TouchableOpacity>

        <View
          style={[
            styles.menuDivider,
            { backgroundColor: currentTheme.borderColor },
          ]}
        />

        <TouchableOpacity style={styles.menuItem} onPress={handleRefresh} accessibilityRole="button">
          <Icon name="refresh" size={20} color={currentTheme.textColor} />
          <Text
            style={[styles.menuItemText, { color: currentTheme.textColor }]}
          >
            {t('screen_work_refresh')}
          </Text>
        </TouchableOpacity>

        <View
          style={[
            styles.menuDivider,
            { backgroundColor: currentTheme.borderColor },
          ]}
        />

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => {
            setMenuVisible(false);
            setWholeWorkVisible(true);
          }}
          accessibilityRole="button"
        >
          <Icon name="translate" size={20} color={currentTheme.textColor} />
          <Text
            style={[styles.menuItemText, { color: currentTheme.textColor }]}
          >
            {t('whole_work_menu')}
          </Text>
        </TouchableOpacity>

        {workLang !== 'zh' ? (
          <>
            <View
              style={[
                styles.menuDivider,
                { backgroundColor: currentTheme.borderColor },
              ]}
            />

            <TouchableOpacity style={styles.menuItem} onPress={handleTranslateScreen} accessibilityRole="button">
              <Icon name="description" size={20} color={currentTheme.textColor} />
              <Text
                style={[styles.menuItemText, { color: currentTheme.textColor }]}
              >
                {t(pageTranslated ? 'translation_results_show_original' : 'screen_work_translate_screen')}
              </Text>
            </TouchableOpacity>
          </>
        ) : null}
    </WorkMenu>
  );

  const renderDownloadHeaderMenu = () => (
    <WorkMenu
      visible={downloadMenuVisible}
      onClose={() => setDownloadMenuVisible(false)}
      anchorRef={downloadButton}
      room={menuRoom}
      theme={currentTheme}
    >
        {[1, 5, 10, 25, -1, -2].map(menuDownloadButton)}

        <View
          style={[
            styles.menuDivider,
            { backgroundColor: currentTheme.borderColor },
          ]}
        />

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => {
            setDownloadMenuVisible(false);
            setNativeDownloadModalVisible(true);
          }}
          accessibilityRole="button"
        >
          <Icon name="download" size={20} color={currentTheme.primaryColor} />
          <Text
            style={[
              styles.menuItemText,
              { color: currentTheme.primaryColor },
            ]}
          >
            {t('screen_work_native_download')}
          </Text>
        </TouchableOpacity>

        <View
          style={[
            styles.menuDivider,
            { backgroundColor: currentTheme.borderColor },
          ]}
        />

        <TouchableOpacity style={styles.menuItem} onPress={askDeleteAll} accessibilityRole="button">
          <Icon name="delete" size={20} color={currentTheme.warningTextColor} />
          <Text
            style={[styles.menuItemText, { color: currentTheme.warningTextColor }]}
          >
            {t('screen_work_delete_all')}
          </Text>
        </TouchableOpacity>
    </WorkMenu>
  );

  const renderNativeDownloadModal = () => (
    <Modal
      transparent={true}
      visible={nativeDownloadModalVisible}
      onDismiss={() => formatsClosedRef.current?.()}
      onRequestClose={() =>
        !nativeDownloadingFormat && setNativeDownloadModalVisible(false)
      }
      animationType="fade"
    >
      <View
        style={[
          styles.nativeModalOverlay,
          { paddingTop: Math.max(24, dialogInsets.top), paddingBottom: Math.max(24, dialogInsets.bottom) },
        ]}
        onAccessibilityEscape={() =>
          !nativeDownloadingFormat && setNativeDownloadModalVisible(false)
        }
      >
        {/* Beside the card, not around it: on Android a card that takes touches does not scroll. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() =>
            !nativeDownloadingFormat && setNativeDownloadModalVisible(false)
          }
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          style={[
            styles.nativeModalCard,
            {
              backgroundColor: currentTheme.cardBackground,
              borderColor: currentTheme.borderColor,
            },
          ]}
        >
          <ScrollView style={styles.dialogScroll}>
          <Text
            style={[styles.nativeModalTitle, { color: currentTheme.textColor }]}
            accessibilityRole="header"
          >
            {t('screen_work_save_as_file')}
          </Text>
          <Text
            style={[
              styles.nativeModalSubtitle,
              { color: currentTheme.secondaryTextColor },
            ]}
          >
            {t('screen_work_choose_format')}
          </Text>

          {NATIVE_DOWNLOAD_FORMATS.map(format => {
            const isDownloading = nativeDownloadingFormat === format;
            return (
              <TouchableOpacity
                key={format}
                style={[
                  styles.nativeFormatRow,
                  { borderColor: currentTheme.borderColor },
                  isDownloading && { opacity: 0.7 },
                ]}
                onPress={() => handleNativeDownload(format)}
                disabled={!!nativeDownloadingFormat}
                accessibilityRole="button"
                // Android reads a busy control without a label as "busy" alone.
                accessibilityLabel={format.toUpperCase()}
                accessibilityState={{ busy: isDownloading }}
              >
                <Icon
                  name={
                    format === 'pdf'
                      ? 'picture-as-pdf'
                      : format === 'html'
                      ? 'code'
                      : 'menu-book'
                  }
                  size={22}
                  color={currentTheme.primaryColor}
                  style={styles.nativeFormatIcon}
                />
                <Text
                  style={[
                    styles.nativeFormatLabel,
                    { color: currentTheme.textColor },
                  ]}
                >
                  {format.toUpperCase()}
                </Text>
                {isDownloading && (
                  <ActivityIndicator
                    size="small"
                    color={currentTheme.primaryColor}
                    style={styles.nativeFormatSpinner}
                  />
                )}
              </TouchableOpacity>
            );
          })}

          {!nativeDownloadingFormat && (
            <TouchableOpacity
              style={[
                styles.nativeCancelButton,
                { backgroundColor: currentTheme.inputBackground },
              ]}
              onPress={() => setNativeDownloadModalVisible(false)}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.nativeCancelText,
                  { color: currentTheme.primaryColor },
                ]}
              >
                {t('general_cancel')}
              </Text>
            </TouchableOpacity>
          )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  const readLabel = () => {
    if (!upNext?.started) return t('screen_work_start_reading');
    const oneChapter = chapters.length === 1;
    if (upNext.finished) return t(oneChapter ? 'screen_work_read_again' : 'screen_work_reread_last_chapter');
    return oneChapter
      ? t('screen_work_continue')
      : t('screen_work_continue_chapter', { number: upNext.index + 1 });
  };

  const renderRoundButton = ({ icon, label, onPress, color, selected, busy = false, buttonRef }) => (
    <TouchableOpacity
      ref={buttonRef}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, busy, disabled: busy }}
      style={[styles.roundButton, { backgroundColor: currentTheme.buttonBackground }]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={currentTheme.primaryColor} />
      ) : (
        <Icon name={icon} size={22} color={color} />
      )}
    </TouchableOpacity>
  );

  const renderActionButtons = () => {
    const label = readLabel();
    const percent = upNext && !upNext.finished ? Math.round(upNext.progress * 100) : 0;
    const disabled = !upNext || isLoadingContinue;
    return (
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={continueReading}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={percent > 0 ? `${label}, ${percent}%` : label}
          accessibilityState={{ busy: isLoadingContinue, disabled }}
          style={[
            styles.readButton,
            // With large text it takes a row of its own.
            fontScale > 1.3 && styles.readButtonWide,
            { backgroundColor: currentTheme.accentFill },
            !upNext && styles.disabled,
          ]}
        >
          {isLoadingContinue ? (
            <ActivityIndicator size="small" color={currentTheme.onAccent} />
          ) : (
            <Text
              numberOfLines={2}
              style={[styles.readButtonText, { color: currentTheme.onAccent }]}
            >
              {label}
              {percent > 0 ? <Text style={styles.readButtonPercent}>{`  ${percent}%`}</Text> : null}
            </Text>
          )}
        </TouchableOpacity>
        {renderRoundButton({
          icon: inLibrary ? 'bookmark' : 'bookmark-border',
          label: t(inLibrary ? 'screen_work_in_library' : 'screen_work_add_to_library'),
          onPress: handleAddToLibrary,
          buttonRef: libraryButton,
          color: inLibrary ? currentTheme.primaryColor : currentTheme.iconColor,
          selected: inLibrary,
        })}
        {renderRoundButton({
          icon: liked ? 'favorite' : 'favorite-border',
          label: t(likeLoading ? 'screen_work_sending' : liked ? 'screen_work_liked' : 'screen_work_like'),
          onPress: handleLike,
          color: liked ? currentTheme.likedColor : currentTheme.iconColor,
          selected: liked,
          busy: likeLoading,
        })}
      </View>
    );
  };

  // The chapters on show stay on show when the work above them goes to their side or back.
  const chapterList = useRef(null);
  const chapterScroll = useRef(0);
  // How high the work and the heading of the chapters are where they stand above them, and how
  // far down the details of the work begin.
  const heights = useRef({});
  const detailsTop = useRef(Infinity);
  const wasBeside = useRef(beside);
  const backUnderInfo = useRef(null);
  const onChapterScroll = useCallback(event => {
    chapterScroll.current = event.nativeEvent.contentOffset.y;
  }, []);
  const showUnderInfo = useCallback(() => {
    const place = backUnderInfo.current;
    const { info, heading } = heights.current;
    if (place === null || !info || !heading) return;
    backUnderInfo.current = null;
    chapterList.current?.scrollToOffset({ offset: place > 0 ? place + info + heading : 0, animated: false });
  }, []);
  useEffect(() => {
    if (wasBeside.current === beside) return;
    wasBeside.current = beside;
    if (!beside) {
      backUnderInfo.current = chapterScroll.current;
      showUnderInfo();
      return;
    }
    const { info = 0, heading = 0 } = heights.current;
    heights.current = {};
    chapterList.current?.scrollToOffset({
      offset: Math.max(0, chapterScroll.current - info - heading),
      animated: false,
    });
  }, [beside, showUnderInfo]);
  const measured = (part, event) => {
    heights.current[part] = event.nativeEvent.layout.height;
    showUnderInfo();
  };

  const renderChapterItem = useCallback(
    ({ item }) => (
      <ChapterItem
        chapter={{
          ...item,
          workId: workId,
          progress: chapterProgress[item.id],
        }}
        index={item.originalIndex}
        currentTheme={currentTheme}
        onPress={() => handleChapterPress(item, item.originalIndex)}
        showDate={showDate}
        translated={wholeWork.translated.has(String(item.id))}
        translate={chapterTranslate}
        fontScale={fontScale}
      />
    ),
    [currentTheme, handleChapterPress, chapterProgress, showDate, workId, wholeWork.translated, chapterTranslate, fontScale],
  );

  const byline = t('screen_work_by_author', { author: work?.author });
  const bylineStyle = [styles.workAuthor, { color: currentTheme.secondaryTextColor }];
  const titleAndAuthor = (
    <>
      <ResultTitle
        original={work?.title}
        translation={pageTranslation.title}
        style={[styles.workTitle, { color: currentTheme.textColor }]}
        accessibilityRole="header"
      />
      {hasProfile(work?.author) ? (
        <TouchableOpacity
          onPress={() => {
            navigation.push('User', {
              username: work?.author,
              currentTheme: currentTheme,
              setScreens: setScreens,
              onBack: () => navigation.goBack(),
              settingsDAO: settingsDAO,
              historyDAO: historyDAO,
              progressDAO: progressDAO,
              kudoHistoryDAO: kudoHistoryDAO,
              libraryDAO: libraryDAO,
              workDAO: workDAO,
              chapterDAO: chapterDAO,
            });
          }}
          accessibilityRole="button"
        >
          <Text style={bylineStyle}>{byline}</Text>
        </TouchableOpacity>
      ) : (
        <Text style={bylineStyle}>{byline}</Text>
      )}
    </>
  );
  const info = (
    <>
      {beside && work ? (
        <View style={styles.titleRow}>
          <FourSquare work={work} size={64} theme={currentTheme} />
          <View style={styles.titleBeside}>{titleAndAuthor}</View>
        </View>
      ) : (
        titleAndAuthor
      )}

      {/* In the table of details beside the chapters. */}
      {!beside && (
        <Text style={[styles.facts, { color: currentTheme.secondaryTextColor }]}>{factLines(work, t)}</Text>
      )}
      {renderActionButtons()}
      <WorkDescription
        work={work}
        currentTheme={currentTheme}
        jsonSettings={jsonSettings}
        whole={beside}
        contentWidth={beside ? detailsWidth - 2 * PAGE_PADDING : undefined}
        translation={showsResult(work?.description, pageTranslation.summary) ? pageTranslation.summary : null}
      />
      {translating ? (
        <ResultAttribution
          madeBy={[...pageMadeBy.split('\n'), ...chaptersMadeBy]}
          style={{ color: currentTheme.secondaryTextColor }}
        />
      ) : null}
    </>
  );

  const details = (
    <WorkDetails
      work={work}
      translations={detailTranslations}
      compact={!beside}
      theme={currentTheme}
      openTagSearch={openTagSearch}
      onShowAllTags={() => setAllTagsVisible(true)}
    />
  );

  const chapterHeader = (
    <View
      style={[
        styles.sectionHeader,
        { borderBottomColor: currentTheme.borderColor, marginTop: 8 },
      ]}
    >
      <Text
        style={[styles.sectionTitle, { color: currentTheme.textColor }]}
        accessibilityRole="header"
      >
        {t('screen_work_chapters_header')}
      </Text>
      <View style={styles.chapterHeaderRight}>
        <Text
          style={[
            styles.chapterCount,
            { color: currentTheme.secondaryTextColor },
          ]}
        >
          {t('screen_work_chapters_count', { count: chapters.length })}
        </Text>
        {chapters.length > 1 ? (
          <TouchableOpacity
            style={styles.orderButton}
            onPress={toggleChapterOrder}
            accessibilityRole="button"
            accessibilityHint={t('screen_work_chapter_order_change')}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          >
            <Icon name="swap-vert" size={18} color={currentTheme.primaryColor} />
            <Text style={[styles.orderText, { color: currentTheme.primaryColor }]}>
              {t(`screen_work_chapter_order_${chapterOrder}`)}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={currentTheme.primaryColor} />
          <Text style={[styles.loadingText, { color: currentTheme.textColor }]}>
            {t('screen_work_loading')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View
          style={[
            styles.header,
            { borderBottomColor: currentTheme.borderColor },
          ]}
        >
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel={t('general_back')}
          >
            <Icon name="arrow-back" size={24} color={currentTheme.textColor} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('general_error')}
          </Text>
        </View>

        <View style={styles.errorContainer}>
          <Icon name="error-outline" size={48} color={currentTheme.iconColor} />
          <Text style={[styles.errorText, { color: currentTheme.textColor }]}>
            {error}
          </Text>
          <TouchableOpacity
            style={[
              styles.retryButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={loadWorkData}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!work) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View style={styles.errorContainer}>
          <Text style={[styles.errorText, { color: currentTheme.textColor }]}>
            {t('screen_work_not_found')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  async function downloadNextChapters(nb) {
    setDownloadMenuVisible(false);
    let startIndex = 0;

    if (nb === -2) {
      startIndex = 0;
    } else {
      // "Unread" is all of it that is, also before the chapter read last.
      const from = nb === -1 ? nextUp(chapters, chapterProgress) : upNext;
      if (!from || from.finished) {
        console.log('Book is finished or fully read.');
        return;
      }
      startIndex = from.index;
    }

    const chapToDl = [];
    let chaptersFound = 0;
    let currentIndex = startIndex;

    while (currentIndex < chapters.length) {
      if (nb > 0 && chaptersFound >= nb) {
        break;
      }

      const chapter = chapters[currentIndex];
      const chId = chapter.id;
      console.log(chapter);

      const alreadyDownloaded = await isDownloaded(workId, chId);

      if (!alreadyDownloaded) {
        chapToDl.push({ workId: workId, chapterId: chId });
        chaptersFound++;
      }

      currentIndex++;
    }

    if (chapToDl.length > 0) {
      console.log(`Adding ${chapToDl.length} chapters to queue.`);
      await addToDownloadQueue(chapToDl);
      showToast(
        t('screen_work_toast_added_chapters_to_queue', {
          count: chapToDl.length,
        }),
        'success',
      );
      await processQueue();
    } else {
      showToast(t('screen_work_toast_no_new_chapters_to_download'), 'error');
    }

    setDownloadMenuVisible(false);
  }

  // Asked while the menu is open: iOS drops an alert shown while one is closing.
  function askDeleteAll() {
    Alert.alert(t('screen_work_delete_all'), t('screen_work_msg_delete_all'), [
      { text: t('general_cancel'), style: 'cancel' },
      { text: t('general_delete'), style: 'destructive', onPress: deleteAllChapters },
    ]);
  }

  async function deleteAllChapters() {
    setDownloadMenuVisible(false);
    for (const chapter of chapters) {
      if (await isDownloaded(workId, chapter.id)) {
        await deleteDownloaded(workId, chapter.id);
      } else {
        // One that failed would come with the next start.
        await forgetDownloads(chapter.id);
      }
    }
  }

  const handleNativeDownload = async format => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setNativeDownloadingFormat(format);
    try {
      const { filename, path, saveAsType } = await exportWork(workId, format, work?.title, {
        onBlocked: showPauseNotice,
      });
      if (saveAsType) {
        // iOS cannot present the save dialog over a list that is closing, so it waits for that.
        // Android can, and does not say when the list has closed.
        await new Promise(resolve => {
          formatsClosedRef.current = resolve;
          setNativeDownloadModalVisible(false);
          // The page is gone, and the list with it.
          if (goneRef.current || Platform.OS !== 'ios') resolve();
        });
        // No second line: it names the Downloads folder, and the reader chose the place.
        if (await saveAs(path, saveAsType)) {
          Toast.show({ type: 'success', text1: t('screen_work_toast_download_complete') });
        }
        return;
      }
      Toast.show({
        type: 'success',
        text1: t('screen_work_toast_download_complete'),
        text2: t('screen_work_toast_download_complete_sub', { filename }),
      });
    } catch (err) {
      if (err instanceof RateLimitedError) {
        // AO3 asked for a pause: nothing was sent, or this export started the pause.
        noticeUnlessShown(err);
      } else if (err?.noDownload) {
        Toast.show({
          type: 'error',
          text1: t('screen_work_toast_download_failed'),
          text2:
            err.noDownload === 'web-page'
              ? t('screen_work_toast_download_not_file')
              : t('screen_work_toast_download_unavailable', { format: format.toUpperCase() }),
        });
      } else {
        Toast.show({
          type: 'error',
          text1: t('screen_work_toast_download_failed'),
          text2: err?.status
            ? t('screen_work_toast_download_failed_sub', { statusCode: err.status })
            : err?.message,
        });
      }
    } finally {
      exportingRef.current = false;
      setNativeDownloadingFormat(null);
      setNativeDownloadModalVisible(false);
    }
  };

  // A declaration: the list header, built above the early returns, uses it.
  async function continueReading() {
    if (!upNext) return;
    setIsLoadingContinue(true);
    await handleChapterPress(upNext.chapter, upNext.index, upNext.finished);
    setIsLoadingContinue(false);
  }

  const handleRefresh = async () => {
    // The menu would come back with the page when it has loaded.
    setMenuVisible(false);
    lookUpAgain();
    try {
      setLoading(true);
      const newWork = await fetchWorkFromWorkID(
        workId,
        workDAO,
        chapterDAO,
        true,
      );
      if (!newWork) {
        Toast.show({
          type: 'error',
          text1: t('screen_work_toast_error_reloading_work'),
          text2: t('screen_work_toast_error_loading_work'),
        });
        setLoading(false);
        return;
      }
      await loadPlaces();
      setWork(newWork);
      setChapters(newWork.chapters);
      setLoading(false);
    } catch (err) {
      Toast.show({
        type: 'error',
        text1: t('screen_work_toast_error_reloading_work'),
        text2: t('screen_work_toast_error_loading_work'),
      });
      setLoading(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: currentTheme.headerBackground,
            borderBottomColor: currentTheme.borderColor,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel={t('general_back')}
        >
          <Icon name="arrow-back" size={24} color={currentTheme.iconColor} />
        </TouchableOpacity>
        <View style={styles.headerSpace} />
        <TouchableOpacity
          ref={downloadButton}
          accessibilityRole="button"
          accessibilityLabel={t('screen_work_download')}
          onPress={() => setDownloadMenuVisible(true)}
          style={styles.menuButton}
        >
          <Icon name="download" size={24} color={currentTheme.iconColor} />
        </TouchableOpacity>
        <TouchableOpacity
          ref={moreButton}
          accessibilityRole="button"
          accessibilityLabel={t('screen_work_more')}
          onPress={() => setMenuVisible(true)}
          style={styles.menuButton}
        >
          <Icon name="more-vert" size={24} color={currentTheme.iconColor} />
        </TouchableOpacity>
      </View>

      {renderHeaderMenu()}
      {renderDownloadHeaderMenu()}
      {renderNativeDownloadModal()}
      <WholeWorkDialog
        visible={wholeWorkVisible}
        onClose={() => setWholeWorkVisible(false)}
        workId={workId}
        chapterIds={chapterIds}
        words={work.words}
        state={wholeWork}
        language={work.language}
        theme={currentTheme}
        t={t}
      />
      <WholeWorkStrip workId={workId} state={wholeWork} theme={currentTheme} t={t} />

      <View style={[styles.page, beside && styles.pageBeside]}>
        {beside ? (
          <ScrollView
            style={[styles.details, { width: detailsWidth, borderRightColor: currentTheme.borderColor }]}
            contentContainerStyle={{ padding: PAGE_PADDING, paddingBottom: PAGE_PADDING + bottomInset }}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={() => handleRefresh()} />}
          >
            {info}
            {details}
          </ScrollView>
        ) : null}
        <View style={styles.page}>
          {beside ? <View style={styles.workInfo}>{chapterHeader}</View> : null}
          <FlatList
            ref={chapterList}
            renderScrollComponent={props => <ChapterScroll {...props} from={detailsTop} alone={beside} />}
            onScroll={onChapterScroll}
            // From 17 on Android would leave out events, the last of a fast fling among them.
            scrollEventThrottle={16}
            data={beside ? orderedChapters : headedChapters}
            // Taken out of sight, Android would no longer count them for ChapterScroll.
            removeClippedSubviews={false}
            renderItem={({ item }) =>
              item === CHAPTERS_HEADING ? (
                <View style={styles.chaptersHeading} onLayout={event => measured('heading', event)}>
                  {chapterHeader}
                </View>
              ) : (
                renderChapterItem({ item })
              )
            }
            keyExtractor={item =>
              item.id ? String(item.id) : String(item.originalIndex)
            }
            ListHeaderComponent={
              beside ? null : (
                <View style={styles.workInfo} onLayout={event => measured('info', event)}>
                  {info}
                  <View
                    onLayout={event => {
                      detailsTop.current = event.nativeEvent.layout.y;
                    }}
                  >
                    {details}
                  </View>
                </View>
              )
            }
            initialNumToRender={10}
            // Rows mounted together have their titles translated in one request, and rows
            // far from the screen are not mounted, so not asked for.
            maxToRenderPerBatch={20}
            windowSize={7}
            contentContainerStyle={[{ paddingBottom: 16 + bottomInset }, column]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={loading}
                onRefresh={() => handleRefresh()}
              />
            }
          />
        </View>
      </View>

      <BookDetailsModal
        book={work}
        isOpen={allTagsVisible}
        onClose={() => setAllTagsVisible(false)}
        mode="allTags"
        theme={currentTheme}
        openTagSearch={openTagSearch}
      />

      <CategorySelectionModal
        visible={showCategoryModal}
        categories={categories}
        onSelect={handleCategorySelect}
        onCancel={() => setShowCategoryModal(false)}
        anchorRef={libraryButton}
        theme={currentTheme}
        title={t('component_quick_actions_add_collection')}
      />

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: hairline,
  },
  backButton: {
    padding: 8,
    marginRight: 8,
  },
  headerSpace: { flex: 1 },
  page: { flex: 1 },
  pageBeside: { flexDirection: 'row' },
  details: { flexGrow: 0, borderRightWidth: hairline },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 16 },
  titleBeside: { flex: 1 },
  workInfo: {
    padding: 16,
    paddingBottom: 0,
  },
  chaptersHeading: { paddingHorizontal: 16 },
  workTitle: {
    fontSize: 26,
    fontWeight: '600',
    marginBottom: 4,
  },
  workAuthor: {
    fontSize: 15,
    marginBottom: 6,
  },
  facts: { ...mono, fontSize: 12, lineHeight: 20, marginBottom: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16 },
  readButton: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 2,
    borderRadius: radius.controlInner,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readButtonWide: { minWidth: '100%', paddingVertical: 8 },
  readButtonText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  readButtonPercent: { ...mono, fontSize: 13, fontWeight: '400' },
  disabled: { opacity: 0.5 },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 12,
    paddingVertical: 12,
    borderBottomWidth: hairline,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  translatedMark: { marginRight: 6 },
  chapterOriginal: { fontSize: 12, fontWeight: 'normal', opacity: 0.7 },
  chapterCount: {
    ...mono,
    fontSize: 13,
  },
  chapterHeaderRight: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  orderButton: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  orderText: { fontSize: 14, marginLeft: 2 },
  chapterItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    justifyContent: 'space-between',
  },
  chapterContent: {
    flex: 1,
    justifyContent: 'center',
    marginRight: 8,
  },
  progressRight: {
    ...mono,
    fontSize: 12,
    fontWeight: '500',
    marginRight: 8,
    minWidth: 35,
    textAlign: 'right',
  },
  chapterTitle: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 0,
  },
  chapterDate: {
    fontSize: 12,
    marginTop: 4,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
    marginVertical: 16,
    ...(IS_TABLET && { maxWidth: 480 }),
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: radius.controlInner,
  },
  retryButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  menuButton: {
    padding: 8,
  },
  menuOverlay: {
    flex: 1,
    alignItems: 'flex-end',
    backgroundColor: 'transparent',
  },
  // Its lines scroll where they do not fit, as on a phone held sideways.
  menuContainer: {
    flexShrink: 1,
    borderRadius: radius.panel,
    borderWidth: hairline,
    // As wide as its longest line.
    minWidth: 180,
    maxWidth: '80%',
    ...dialogShadow,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  menuItemText: {
    flexShrink: 1,
    fontSize: 16,
    marginLeft: 12,
  },
  menuDivider: {
    height: hairline,
    width: '100%',
  },
  rightActionContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  downloadIconWrapper: {
    padding: 4,
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeModalOverlay: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialogScroll: {
    flexGrow: 0,
  },
  nativeModalCard: {
    width: '100%',
    maxWidth: 480,
    flexShrink: 1,
    borderRadius: radius.surface,
    borderWidth: hairline,
    padding: 20,
    ...dialogShadow,
  },
  nativeModalTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 4,
  },
  nativeModalSubtitle: {
    fontSize: 13,
    marginBottom: 16,
  },
  nativeFormatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: hairline,
  },
  nativeFormatIcon: {
    marginRight: 14,
  },
  nativeFormatLabel: {
    fontSize: 16,
    fontWeight: '500',
    flex: 1,
  },
  nativeFormatSpinner: {
    marginLeft: 8,
  },
  nativeCancelButton: {
    marginTop: 14,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: radius.controlInner,
  },
  nativeCancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
  },
});

export default ChapterInfoScreen;
