import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  addToDownloadQueue,
  getDownloadQueue,
} from '../../downloads/DownloadQueue';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteDownloaded, isDownloaded } from '../../downloads/Downloader';
import Toast from 'react-native-toast-message';
import { processQueue } from '../../downloads/DownloadManager';
import { useTranslation } from 'react-i18next';
import { hairline, radius } from '../../utils/tokens';
import FourSquare from '../common/FourSquare';

const UpdateBookCard = ({ update, workDAO, theme, onPress, style }) => {
  const [work, setWork] = useState(null);
  const [loading, setLoading] = useState(true);

  const [isInQueue, setIsInQueue] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isDownloadedFile, setIsDownloadedFile] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const isMounted = useRef(true);

  const {t} = useTranslation();

  useEffect(() => {
    loadWork();
  }, [update.workId]);

  const loadWork = async () => {
    try {
      const workData = await workDAO.get(update.workId);
      setWork(workData);
    } catch (error) {
      console.error('Error loading work:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    isMounted.current = true;
    const checkStatus = async () => {
      if (!update.workId || !update.chapterID) return;
      const queue = await getDownloadQueue();
      const failedJson = await AsyncStorage.getItem('failedDownloads');
      const failedList = failedJson ? JSON.parse(failedJson) : [];
      const exists = await isDownloaded(update.workId, update.chapterID);

      if (isMounted.current) {
        setIsInQueue(queue.some(q => String(q.chapterId) === String(update.chapterID)));
        setHasFailed(failedList.some(f => String(f.chapterId) === String(update.chapterID)));
        setIsDownloadedFile(exists);
      }
    };
    checkStatus();

    const qSub = DeviceEventEmitter.addListener('queue_updated', (q) => {
      if (isMounted.current) {
        setIsInQueue(q.some(item => String(item.chapterId) === String(update.chapterID)));
      }
    });

    const fSub = DeviceEventEmitter.addListener('failures_updated', (f) => {
      if (isMounted.current) {
        setHasFailed(f.some(item => String(item.chapterId) === String(update.chapterID)));
      }
    });

    const cSub = DeviceEventEmitter.addListener('download_completed', (data) => {
      if (isMounted.current && String(data.chapterId) === String(update.chapterID)) {
        setIsInQueue(false);
        setIsDownloadedFile(data.success);
        if (!data.success) setHasFailed(true);
      }
    });

    const rSub = DeviceEventEmitter.addListener('chapter_deleted', (data) => {
      if (isMounted.current && String(data.chapterId) === String(update.chapterID)) {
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
  }, [update.chapterID, update.workId])

  const deleteDownload = async () => {
    try {
      setIsInQueue(true);
      await deleteDownloaded(update.workId, update.chapterID);
      setIsDownloadedFile(false);
      setShowDelete(false);
    } catch (error) {
      Toast.show({ type: "error", text1: t("component_update_bookcard_deletion_failed"), text2: error.message });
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

    if (hasFailed) {
      const failedJson = await AsyncStorage.getItem('failedDownloads');
      const failedList = failedJson ? JSON.parse(failedJson) : [];
      const newList = failedList.filter(f => String(f.chapterId) !== String(update.chapterID));
      await AsyncStorage.setItem('failedDownloads', JSON.stringify(newList));
      setHasFailed(false);
      DeviceEventEmitter.emit('failures_updated', newList);
    }

    setIsInQueue(true);
    await addToDownloadQueue({ workId: update.workId, chapterId: update.chapterID });
    processQueue();
  };

  // What the icon below shows.
  const downloadLabel = () => {
    if (isInQueue) return t('general_download_queued');
    if (isDownloadedFile && showDelete) return t('general_delete_download');
    if (isDownloadedFile) return t('general_downloaded');
    if (hasFailed) return t('general_download_failed');
    return t('screen_work_download');
  };

  // Picked by name from a menu, so deleting does without the button's second tap.
  const actions = isInQueue
    ? []
    : isDownloadedFile
    ? [{ name: 'delete', label: t('general_delete_download') }]
    : [{ name: 'download', label: hasFailed ? t('general_download_failed') : t('screen_work_download') }];

  const renderDownloadIcon = () => {
    if (isInQueue) return <ActivityIndicator size="small" color={theme.primaryColor} />;
    if (isDownloadedFile && showDelete) return <Icon name="delete" size={24} color={theme.warningTextColor} />;
    if (isDownloadedFile) return <Icon name="check-circle" size={24} color={theme.primaryColor} />;
    if (hasFailed) return <Icon name="error-outline" size={24} color={theme.warningTextColor} />;
    return <Icon name="download" size={24} color={theme.secondaryTextColor} />;
  };


  if (loading || !work) {
    return (
      <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }, style]}>
        <Text style={[styles.loadingText, { color: theme.secondaryTextColor }]}>{t("general_loading")}</Text>
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityActions={actions}
      onAccessibilityAction={event => {
        if (isInQueue) return;
        if (event.nativeEvent.actionName === 'download') handleDownloadPress();
        if (event.nativeEvent.actionName === 'delete') deleteDownload();
      }}
      style={[
        styles.card,
        {
          backgroundColor: theme.cardBackground,
          borderColor: theme.borderColor,
        },
        style,
      ]}
    >
      <View style={styles.content}>
        <FourSquare work={work} size={40} theme={theme} style={styles.fourSquare} />

        {/* Title and metadata */}
        <View style={styles.textContent}>
          <Text
            style={[styles.title, { color: theme.textColor }]}
            numberOfLines={2}
          >
            {work.title}
          </Text>
          <Text style={[styles.chapter, { color: theme.primaryColor }]}>
            {t("component_history_item_chapter_start", {start: update.chapterNumber})}
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleDownloadPress}
          style={{ right: 8}}
          accessibilityRole="button"
          accessibilityLabel={downloadLabel()}
          // iOS adds this label to the card's text: only a state belongs there.
          accessibilityElementsHidden={!isInQueue && (isDownloadedFile ? showDelete : !hasFailed)}
          accessibilityState={{ busy: isInQueue }}
        >
          {renderDownloadIcon()}
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: radius.surface,
    borderWidth: hairline,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fourSquare: {
    marginRight: 12,
  },
  textContent: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },
  chapter: {
    fontSize: 13,
    fontWeight: '500',
  },
  loadingText: {
    fontSize: 14,
  },
});

export default UpdateBookCard;