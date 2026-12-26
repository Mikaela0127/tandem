import React, { useCallback, useEffect, useState } from 'react';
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
import { useTranslation } from 'react-i18next';
import ChapterReader from './chapterReader';
import ReaderChapters from '../components/Reader/ReaderChapters';
import ReaderPanel from '../components/Reader/ReaderPanel';
import { processQueue } from '../downloads/DownloadManager';
import { addToDownloadQueue } from '../downloads/DownloadQueue';
import { getJsonSettings } from '../storage/jsonSettings';
import {
  navigateToChapter,
  navigateToNextChapter,
  navigateToPreviousChapter,
} from '../utils/ChapterNavigationHelpers';
import { useReaderPanels } from '../utils/readerPanels';
import { IS_TABLET } from '../utils/tablet';
import { radius } from '../utils/tokens';

// The route "Reader": one chapter at a time, and what stays while the chapters change.
export const ReaderWrapper = ({ route }) => {
  const {
    initialChapterData,
    currentTheme,
    setScreens,
    screens,
    chapterList,
    historyDAO,
    progressDAO,
    settingsDAO,
    jsonSettings,
    libraryDAO,
    chapterDAO,
    kudoHistoryDAO,
    workDAO,
    chapterTitles,
  } = route.params;

  const { t } = useTranslation();
  const panels = useReaderPanels();
  const [chapterData, setChapterData] = useState(initialChapterData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(undefined);

  useEffect(() => {
    libraryDAO.updateReadIndex(chapterData.workId);
  }, [chapterData.workId, libraryDAO]);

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

  const handleNextChapter = useCallback(async () => {
    try {
      if (loading || !chapterData.hasNextChapter) return;
      setError();
      setLoading(true);
      await navigateToNextChapter({
        workId: chapterData.workId,
        chapterList: chapterList,
        currentChapterIndex: chapterData.chapterIndex,
        currentTheme: currentTheme,
        onChapterChange: handleChapterChange,
        historyDAO,
        settingsDAO,
      });

      const { downloadWhileReading } = jsonSettings ?? (await getJsonSettings());

      if (
        downloadWhileReading &&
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
      console.log(error);
      setError(error);
    }
  }, [
    loading,
    chapterData,
    chapterList,
    currentTheme,
    historyDAO,
    settingsDAO,
    jsonSettings,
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
        currentTheme: currentTheme,
        onChapterChange: handleChapterChange,
        historyDAO,
        settingsDAO,
      });
    } catch (error) {
      console.log(error);
      setError(error);
    }
  }, [
    loading,
    chapterData,
    chapterList,
    currentTheme,
    historyDAO,
    settingsDAO,
  ]);

  const openChapter = async index => {
    if (loading) return;
    if (panels.left.where === 'over') panels.close('left');
    if (index === chapterData.chapterIndex) return;
    try {
      setLoading(true);
      await navigateToChapter({
        workId: chapterData.workId,
        chapterList,
        index,
        currentTheme,
        onChapterChange: handleChapterChange,
        historyDAO,
        settingsDAO,
      });
    } catch (error) {
      console.log(error);
      setError(error);
    }
  };

  if (error) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View style={styles.errorContainer}>
          <Icon name="error-outline" size={48} color={currentTheme.iconColor} />
          <Text style={[styles.errorText, { color: currentTheme.textColor }]}>
            {error.toString()}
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
    >
      <StatusBar backgroundColor={currentTheme.headerBackground} />
      {IS_TABLET ? (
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
      ) : null}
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
          workId={chapterData.workId}
          workTitle={chapterData.workTitle}
          chapterTitle={chapterData.chapterTitle}
          chapterID={chapterData.chapterId}
          htmlContent={chapterData.htmlContent}
          currentChapterIndex={chapterData.chapterIndex}
          totalChapters={chapterList.length}
          hasNextChapter={chapterData.hasNextChapter}
          hasPreviousChapter={chapterData.hasPreviousChapter}
          onNextChapter={handleNextChapter}
          onPreviousChapter={handlePreviousChapter}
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
