import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { SafeAreaView } from 'react-native-safe-area-context';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import ChapterReader from './chapterReader';
import { setToastTheme } from '../components/common/CustomToast';
import ReaderChapters from '../components/Reader/ReaderChapters';
import ReaderPanel from '../components/Reader/ReaderPanel';
import { processQueue } from '../downloads/DownloadManager';
import { addToDownloadQueue } from '../downloads/DownloadQueue';
import { useLeftPlaces } from '../reader/leftPlaces';
import { readerTheme } from '../reader/papers';
import { useReaderSettings } from '../reader/readerSettings';
import { getJsonSettings } from '../storage/jsonSettings';
import { ao3Link } from '../utils/ao3Links';
import {
  navigateToChapter,
  navigateToNextChapter,
  navigateToPreviousChapter,
} from '../utils/ChapterNavigationHelpers';
import { useReaderPanels } from '../utils/readerPanels';
import { useReadingScreen } from '../utils/readingScreen';
import { IS_TABLET } from '../utils/tablet';
import { radius } from '../utils/tokens';
import { RateLimitedError } from '../web/ao3Pace';
import { noticeUnlessShown } from '../web/pauseNotice';
import { forLog } from '../web/hideFromLog';

const paintNavigationBar = theme =>
  SystemNavigationBar.setNavigationColor(
    theme.backgroundColor,
    theme.name === 'light' ? 'dark' : 'light',
    'navigation',
  );

// The route "Reader": one chapter at a time, and what stays while the chapters change.
export const ReaderWrapper = ({ route, navigation }) => {
  const {
    initialChapterData,
    // Also what a chapter is asked for with: its page finds the paper by itself.
    currentTheme: appTheme,
    setScreens,
    screens,
    chapterList,
    historyDAO,
    progressDAO,
    settingsDAO,
    libraryDAO,
    chapterDAO,
    kudoHistoryDAO,
    workDAO,
    chapterTitles,
  } = route.params;

  const { t } = useTranslation();
  const focused = useIsFocused();
  const panels = useReaderPanels();
  const settings = useReaderSettings();
  // The colours of everything here, from the paper that was chosen.
  const currentTheme = readerTheme(appTheme, settings);
  const stayAwake = useReadingScreen(focused, settings.keepOn);
  const [chapterData, setChapterData] = useState(initialChapterData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(undefined);
  const leftPlaces = useLeftPlaces(chapterData.workId);

  // While AO3 wants a pause that another request has met, nothing is sent, and nothing else says why.
  useEffect(() => {
    if (error instanceof RateLimitedError) noticeUnlessShown(error);
  }, [error]);

  // Android's buttons stand on the page, and toasts over it. Both are the app's again when the
  // reader is left.
  useEffect(() => {
    if (!focused || currentTheme === appTheme) return undefined;
    paintNavigationBar(currentTheme);
    setToastTheme(currentTheme);
    return () => {
      paintNavigationBar(appTheme);
      setToastTheme(null);
    };
  }, [focused, currentTheme, appTheme]);

  const handleChapterChange = newChapterData => {
    setError(false);
    if (newChapterData) {
      setChapterData(prevData => ({
        ...newChapterData,
        workTitle: prevData.workTitle,
      }));
    }
    setLoading(false);
  };

  // `fromStart` holds until the reader moves: after an error the chapter opens again, at the place
  // that was reached in it.
  const handleProgress = () => {
    stayAwake();
    if (chapterData.fromStart) setChapterData(data => ({ ...data, fromStart: false }));
  };

  const handleNextChapter = useCallback(async () => {
    try {
      if (loading || !chapterData.hasNextChapter) return;
      setError();
      setLoading(true);
      await navigateToNextChapter({
        workId: chapterData.workId,
        chapterList: chapterList,
        currentChapterIndex: chapterData.chapterIndex,
        currentTheme: appTheme,
        onChapterChange: next =>
          handleChapterChange({ ...next, fromStart: next.chapterId !== chapterData.cameFrom }),
        historyDAO,
        settingsDAO,
      });
    } catch (error) {
      console.log(forLog(error));
      setError(error);
      return;
    }

    // The chapter is open: a download ahead that fails does not take it away again.
    try {
      const { downloadWhileReading } = await getJsonSettings();

      if (
        downloadWhileReading &&
        (await settingsDAO.getSettings()).isIncognitoMode === false &&
        (await libraryDAO.isInLibrary(chapterData.workId))
      ) {
        for (let i = 0; i < downloadWhileReading; i++) {
          const index = chapterData.chapterIndex + 2 + i;
          if (chapterList.length <= index) break;
          await addToDownloadQueue({
            workId: chapterData.workId,
            chapterId: chapterList[index].id,
          });
        }
        processQueue();
      }
    } catch (error) {
      console.log(forLog(error));
    }
  }, [
    loading,
    chapterData,
    chapterList,
    appTheme,
    historyDAO,
    settingsDAO,
    libraryDAO,
  ]);

  const handlePreviousChapter = useCallback(async () => {
    try {
      if (loading || !chapterData.hasPreviousChapter) return;
      setLoading(true);
      await navigateToPreviousChapter({
        workId: chapterData.workId,
        chapterList: chapterList,
        currentChapterIndex: chapterData.chapterIndex,
        currentTheme: appTheme,
        // After a look into the chapter before it, the one that was left opens where it was, or at its
        // start again where nobody has moved in it yet. Not from further back: there the reader is
        // reading anew.
        onChapterChange: previous =>
          handleChapterChange({
            ...previous,
            cameFrom: chapterData.cameFrom === undefined && !chapterData.fromStart ? chapterData.chapterId : null,
          }),
        historyDAO,
        settingsDAO,
      });
    } catch (error) {
      console.log(forLog(error));
      setError(error);
    }
  }, [
    loading,
    chapterData,
    chapterList,
    appTheme,
    historyDAO,
    settingsDAO,
  ]);

  // Known at once, `loading` only from the next drawing on: the page can have told of one more tap by then.
  const opening = useRef(false);
  const openChapter = async index => {
    if (loading) return;
    if (panels.left.where === 'over') panels.close('left');
    if (index === chapterData.chapterIndex) return;
    // Who chooses a chapter that was read to its end, and begun anew without a move, is led to its end.
    const { id } = chapterList[index];
    const left = leftPlaces.get(id);
    if (left?.anew) leftPlaces.set(id, { ...left, anew: false });
    try {
      opening.current = true;
      setLoading(true);
      await navigateToChapter({
        workId: chapterData.workId,
        chapterList,
        index,
        currentTheme: appTheme,
        onChapterChange: handleChapterChange,
        historyDAO,
        settingsDAO,
      });
    } catch (error) {
      console.log(forLog(error));
      setError(error);
    } finally {
      opening.current = false;
    }
  };

  // A link that was tapped in the chapter. False if the app has no page for it. The reader stays as it is under
  // the page of a work or a person, so Back leads to the same place in the text.
  const openInApp = url => {
    // The second of two quick taps. What the first one has asked for is on its way.
    if (opening.current || !navigation.isFocused()) return true;
    const link = ao3Link(url);
    if (!link) return false;
    const { work, chapter, user } = link;
    const params = {
      currentTheme: appTheme,
      setScreens,
      settingsDAO,
      historyDAO,
      progressDAO,
      libraryDAO,
      chapterDAO,
      kudoHistoryDAO,
      workDAO,
    };
    if (user) {
      navigation.push('User', { ...params, username: user, onBack: () => navigation.goBack() });
      return true;
    }
    const isThisWork = !work || work === String(chapterData.workId);
    const index = chapter && isThisWork ? chapterList.findIndex(({ id }) => String(id) === chapter) : -1;
    // In the open chapter "#" asks for a place, that of a note for example. The browser goes to it.
    if (index === chapterData.chapterIndex && url.includes('#')) return false;
    if (index >= 0) openChapter(index);
    // The work's page looks for a chapter that is asked for by its address, also for one newer than this list.
    else if (work) navigation.push('Work', { ...params, workId: work, url: chapter && url });
    // A chapter of another work, and only AO3 knows of which.
    else return false;
    return true;
  };

  const statusBar = focused ? (
    <StatusBar
      barStyle={currentTheme.name === 'light' ? 'dark-content' : 'light-content'}
      backgroundColor={currentTheme.headerBackground}
    />
  ) : null;

  if (error) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        {statusBar}
        <View style={styles.errorContainer}>
          <Icon name="error-outline" size={48} color={currentTheme.iconColor} />
          <Text style={[styles.errorText, { color: currentTheme.textColor }]}>
            {t('screen_work_toast_failed_to_load_chapter')}
          </Text>
          <TouchableOpacity
            style={[
              styles.retryButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={() => handleChapterChange(chapterData)}
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_back')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    // No bottom edge: the text runs under the home indicator instead of leaving
    // a blank band; ChapterReader keeps its own controls above it.
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
        IS_TABLET && styles.withPanels,
      ]}
      // Every touch, also one in a dialog that the reader has opened.
      onTouchStartCapture={stayAwake}
    >
      {statusBar}
      <ReaderPanel side="left" panel={panels.left} onClose={() => panels.close('left')} theme={currentTheme}>
        <ReaderChapters
          workId={chapterData.workId}
          chapters={chapterList}
          current={chapterData.chapterIndex}
          shown={panels.left.where !== 'away'}
          titles={chapterTitles}
          progressDAO={progressDAO}
          onOpen={openChapter}
          onClose={() => panels.close('left')}
          theme={currentTheme}
        />
      </ReaderPanel>
      {loading ? (
        <>
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={currentTheme.primaryColor} />
          </View>
          {/* The chapter that comes brings its own. */}
          {panels.right.where === 'beside' ? <View style={{ width: panels.right.width }} /> : null}
        </>
      ) : (
        <ChapterReader
          panels={panels}
          currentTheme={currentTheme}
          appTheme={appTheme}
          workId={chapterData.workId}
          workTitle={chapterData.workTitle}
          chapterTitle={chapterData.chapterTitle}
          chapterID={chapterData.chapterId}
          firstChapterID={chapterList[0]?.id}
          lastChapterID={chapterList[chapterList.length - 1]?.id}
          htmlContent={chapterData.htmlContent}
          fromStart={chapterData.fromStart}
          currentChapterIndex={chapterData.chapterIndex}
          totalChapters={chapterList.length}
          hasNextChapter={chapterData.hasNextChapter}
          hasPreviousChapter={chapterData.hasPreviousChapter}
          onNextChapter={handleNextChapter}
          onPreviousChapter={handlePreviousChapter}
          nextTitle={chapterList[chapterData.chapterIndex + 1]?.title}
          previousTitle={chapterList[chapterData.chapterIndex - 1]?.title}
          chapterTitles={chapterTitles}
          onProgressUpdate={handleProgress}
          openInApp={openInApp}
          leftPlaces={leftPlaces}
          settingsDAO={settingsDAO}
          progressDAO={progressDAO}
          historyDAO={historyDAO}
          chapterDAO={chapterDAO}
          kudoHistoryDAO={kudoHistoryDAO}
          libraryDAO={libraryDAO}
          setScreens={setScreens}
          workDAO={workDAO}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  withPanels: { flexDirection: 'row' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
});
