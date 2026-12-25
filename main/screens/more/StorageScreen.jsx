import {
  Alert,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import RNFS from 'react-native-fs';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bar } from 'react-native-progress';
import { useContext, useEffect, useRef, useState } from 'react';
import DeviceInfo from 'react-native-device-info';
import { countDownloads, deleteAllDownloads } from '../../downloads/Downloader';
import { AppContext } from '../../app';
import { clearUnusedCache } from '../../storage/Database';
import { backupNeedsSaveDialog, exportBackup, importBackup, PICKED_COPY_NAME } from '../../storage/Backups';
import {
  errorCodes,
  isErrorWithCode,
  keepLocalCopy,
  pick,
  saveDocuments,
  types,
} from '@react-native-documents/picker';
import RNRestart from 'react-native-restart';
import { column } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';
import BackButton from '../../components/common/BackButton';
import { shareFrom } from '../../utils/shareFrom';

export default function StorageScreen({ route }) {
  const { setScreens, currentTheme, databaseObj } = route.params;
  const { workDAO, chapterDAO } = useContext(AppContext)

  console.log(databaseObj);

  const navigation = useNavigation();

  function onBack() {
    navigation.goBack();
  }

  const { t } = useTranslation();

  // At the bottom: at the top it covers the Back arrow while it shows. High enough to clear
  // the tab bar of the screen that Back leads to.
  const { bottom } = useSafeAreaInsets();
  const showToast = message =>
    Toast.show({ ...message, position: 'bottom', bottomOffset: bottom + 64 });

  const [storageData, setStorageData] = useState();
  const [downloadedCount, setDownloadedCount] = useState();
  const [cachedWorksCount, setCachedWorksCount] = useState();
  const [cachedChaptersCount, setCachedChaptersCount] = useState();

  async function getStorageData() {
    const totalSpace = await DeviceInfo.getTotalDiskCapacity();
    const freeSpace = await DeviceInfo.getFreeDiskStorage();

    const totalRawGB = totalSpace / (1024 * 1024 * 1024);
    const freeRawGB = freeSpace / (1024 * 1024 * 1024);
    const usedRawGB = totalRawGB - freeRawGB;

    setStorageData({
      totalSpace: totalSpace,
      freeSpace: freeSpace,
      totalGB: totalRawGB.toFixed(2),
      freeGB: freeRawGB.toFixed(2),
      usedGB: usedRawGB.toFixed(2),
    });
  }

  async function getDownloadedCount() {
    setDownloadedCount(await countDownloads());
  }

  async function getCachedCount() {
    setCachedWorksCount(await workDAO.countWorks());
    setCachedChaptersCount(await chapterDAO.countChapters());
  }

  useEffect(() => {
    getStorageData();
    getDownloadedCount();
    getCachedCount();
  }, []);

  async function clearCache() {
    clearUnusedCache(databaseObj)
      .then(count => {
        showToast({
          text1: t('screen_storage_button_clear_unused_cache_success_1'),
          text2: t(`screen_storage_button_clear_unused_cache_success_2`, {
            count: count,
          }),
          type: 'success',
        });
    }).catch(err => {
      showToast({
        text1: t('screen_storage_button_clear_unused_cache_err_1'),
        text2: t(`screen_storage_button_clear_unused_cache_err_2`, {
          error: err.message,
        }),
        type: 'error',
      });
    }).finally(() => {
      getCachedCount();
      getStorageData();
    });
  }

  function askDeleteDownloads() {
    Alert.alert(
      t('screen_storage_button_delete_downloaded'),
      t('screen_storage_msg_delete_downloaded'),
      [
        { text: t('general_cancel'), style: 'cancel' },
        { text: t('general_delete'), style: 'destructive', onPress: deleteDownloads },
      ],
    );
  }

  async function deleteDownloads() {
    await deleteAllDownloads().then(res => {
      if (!res) {
        showToast({
          type: 'success',
          text1: t('screen_storage_button_delete_downloaded_success_1'),
          text2: t('screen_storage_button_delete_downloaded_success_2'),
        });
      } else {
        showToast({
          type: 'error',
          text1: t('screen_storage_button_delete_downloaded_err_1'),
          text2: t('screen_storage_button_delete_downloaded_err_2', { error: res.message }),
        });
      }
    }).finally(() => {
      getDownloadedCount();
      getStorageData()
    })
  }

  // One backup or restore from this screen at a time; after a restore it stays set
  // until the app restarts.
  const busy = useRef(false);
  const backupButton = useRef(null);

  // Android 10 does not empty a file the picker writes to: a backup saved over a larger one
  // kept the end of the old one and could not be read. RNFS empties the file first.
  async function replaceWhole(path, uri) {
    try {
      await RNFS.copyFile(path, uri);
    } catch (err) {
      // The place (a cloud folder, say) cannot open its files that way; nothing was changed,
      // and the picker's copy is complete. The same code says that our own file is gone.
      if (err?.code !== 'ENOENT' || !(await RNFS.exists(path))) throw err;
    }
  }

  // The system's "save as" dialog. Returns false when the reader closes it without saving.
  async function saveBackupAs(path) {
    try {
      const [saved] = await saveDocuments({
        sourceUris: [`file://${path}`],
        mimeType: 'application/zip',
        fileName: path.slice(path.lastIndexOf('/') + 1),
        copy: true,
      });
      // A failed copy can come back as a field instead of a rejection.
      if (saved.error) throw new Error(saved.error);
      if (Platform.Version === 29) await replaceWhole(path, saved.uri);
      return true;
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return false;
      throw err;
    } finally {
      RNFS.unlink(path).catch(() => {});
    }
  }

  async function createBackup() {
    if (busy.current) return;
    busy.current = true;
    try {
      const path = await exportBackup();
      if (backupNeedsSaveDialog()) {
        // No second line: it names the Download folder, and the reader chose the place.
        if (await saveBackupAs(path)) {
          showToast({
            type: 'success',
            text1: t('screen_storage_button_create_backup_success_1'),
          });
        }
        return;
      }
      if (Platform.OS === 'ios') {
        // The file is temporary: the reader keeps it through the share sheet (Save to
        // Files, AirDrop and so on), and it is deleted once the sheet closes.
        let result;
        try {
          result = await Share.share({ url: `file://${path}` }, shareFrom(backupButton));
        } finally {
          RNFS.unlink(path).catch(() => {});
        }
        if (result.action === Share.sharedAction) {
          showToast({
            type: 'success',
            text1: t('screen_storage_button_create_backup_success_1'),
          });
        }
        return;
      }
      showToast({
        type: 'success',
        text1: t('screen_storage_button_create_backup_success_1'),
        text2: t('screen_storage_button_create_backup_success_2'),
      });
    } catch (err) {
      showToast({
        type: 'error',
        text1: t('screen_storage_button_create_backup_err_1'),
        text2: t('screen_storage_button_create_backup_err_2', {
          error: err?.message ?? String(err),
        }),
      });
    } finally {
      busy.current = false;
    }
  }

  async function onImportBackup() {
    Alert.alert(
      t('screen_storage_msg_import_backup_warning_1'),
      t('screen_storage_msg_import_backup_warning_2'),
      [
        {
          text: t('general_cancel'),
          onPress: () => {
            showToast({
              type: 'error',
              text1: t('screen_storage_button_import_backup_cancel_1'),
              text2: t('screen_storage_button_import_backup_cancel_2'),
            });
          },
          style: 'cancel',
        },
        {
          text: t('general_proceed'),
          onPress: async () => {
            if (busy.current) return;
            busy.current = true;
            let restarting = false;
            try {
              const [file] = await pick({
                type: [types.zip],
              });

              // The picked file may be in another app: only a copy can be read in parts.
              const [copy] = await keepLocalCopy({
                files: [{ uri: file.uri, fileName: PICKED_COPY_NAME }],
                destination: 'cachesDirectory',
              });
              if (copy.status !== 'success') throw new Error(copy.copyError);
              const zipPath = decodeURIComponent(copy.localUri.replace('file://', ''));
              try {
                await importBackup(zipPath);
              } finally {
                // With the folder the picker made for it.
                await RNFS.unlink(zipPath.slice(0, zipPath.lastIndexOf('/'))).catch(() => {});
              }

              showToast({
                type: 'success',
                text1: t('screen_storage_button_import_backup_success_1'),
                text2: t('screen_storage_button_import_backup_success_2'),
              });

              restarting = true;
              setTimeout(() => {
                RNRestart.restart();
              }, 1200);
            } catch (err) {
              if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
                showToast({
                  type: 'error',
                  text1: t('screen_storage_button_import_backup_cancel_1'),
                  text2: t('screen_storage_button_import_backup_cancel_2'),
                });
              } else {
                showToast({
                  type: 'error',
                  text1: t('screen_storage_button_import_backup_err_1'),
                  text2: t('screen_storage_button_import_backup_err_2', { error: err.message }),
                });
                // The restored database is in place but closed: only a restart opens it.
                if (err?.restartNeeded) {
                  restarting = true;
                  setTimeout(() => RNRestart.restart(), 2500);
                }
              }
            } finally {
              if (!restarting) busy.current = false;
            }
          },
        },
      ],
    );
  }

  return (
    <SafeAreaView
      style={[
        { backgroundColor: currentTheme.backgroundColor },
        styles.container,
      ]}
    >
      <View style={styles.header}>
        <BackButton onPress={onBack} color={currentTheme.textColor} page={{ outside: 20, content: 0 }} />
        <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('screen_storage_title')}
        </Text>
      </View>
      <ScrollView style={styles.content} contentContainerStyle={column}>
        <View
          style={[
            styles.pageSection,
            { borderColor: currentTheme.borderColor },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Icon name="storage" size={20} color={currentTheme.iconColor} />
            <Text
              style={[styles.sectionTitle, { color: currentTheme.textColor }]}
              accessibilityRole="header"
            >
              {t('screen_storage_section_storage')}
            </Text>
          </View>
          <View
            style={[
              styles.pane,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <Text
              style={[
                { color: currentTheme.textColor, paddingBottom: 4 },
                styles.text,
              ]}
            >
              {t('screen_storage_msg_usage', {
                total: storageData?.totalGB || '?',
                used: storageData?.usedGB || '?',
              })}
            </Text>
            <Bar
              progress={
                storageData?.freeGB &&
                storageData?.totalGB &&
                storageData.usedGB / storageData.totalGB
              }
              width={null}
              color={currentTheme.accentFill}
              backgroundColor={currentTheme.inputBackground}
              borderColor={currentTheme.borderColor}
              height={10}
              borderWidth={hairline}
              borderRadius={radius.pill}
            />
            <Text
              style={[
                { color: currentTheme.textColor, paddingTop: 10 },
                styles.text,
              ]}
            >
              {t('screen_storage_msg_downloaded_count', {
                count: downloadedCount?.chapterCount ?? t('general_loading'),
              })}
            </Text>
            <Text style={[{ color: currentTheme.textColor }, styles.text]}>
              {t('screen_storage_msg_cached_works_count', {
                count: cachedWorksCount,
              })}
            </Text>
            <Text style={[{ color: currentTheme.textColor }, styles.text]}>
              {t('screen_storage_msg_cached_chapters_count', {
                count: cachedChaptersCount,
              })}
            </Text>
          </View>

          <TouchableOpacity onPress={clearCache} accessibilityRole="button">
            <Text
              style={[
                styles.button,
                {
                  color: currentTheme.primaryColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              {t('screen_storage_button_clear_unused_cache')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={askDeleteDownloads} accessibilityRole="button">
            <Text
              style={[
                styles.button,
                {
                  color: currentTheme.warningTextColor,
                  backgroundColor: currentTheme.inputBackground,
                },
              ]}
            >
              {t('screen_storage_button_delete_downloaded')}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.sectionHeader}>
          <Icon name="sd-card" size={20} color={currentTheme.iconColor} />
          <Text
            style={[styles.sectionTitle, { color: currentTheme.textColor }]}
            accessibilityRole="header"
          >
            {t('screen_storage_section_backups')}
          </Text>
        </View>
        <TouchableOpacity
          ref={backupButton}
          onPress={createBackup}
          accessibilityRole="button"
        >
          <Text
            style={[
              styles.button,
              {
                color: currentTheme.onAccent,
                backgroundColor: currentTheme.accentFill,
              },
            ]}
          >
            {t('screen_storage_button_create_backup')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onImportBackup} accessibilityRole="button">
          <Text
            style={[
              styles.button,
              {
                color: currentTheme.primaryColor,
                backgroundColor: currentTheme.inputBackground,
              },
            ]}
          >
            {t('screen_storage_button_import_backup')}
          </Text>
        </TouchableOpacity>

        <Text
          style={[styles.text, { color: currentTheme.secondaryTextColor, paddingTop: 10 }]}
        >
          {t('screen_storage_msg_backup_1')}
        </Text>
        <Text
          style={[styles.text, { color: currentTheme.secondaryTextColor, paddingTop: 10 }]}
        >
          {t('screen_storage_msg_backup_2')}
        </Text>
        <Text
          style={[styles.text, { color: currentTheme.secondaryTextColor, paddingTop: 10 }]}
        >
          {t('screen_storage_msg_backup_3')}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingBottom: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 12,
  },
  settingText: {
    fontSize: 16,
    marginBottom: 12,
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sliderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  slider: {
    flex: 1,
    marginRight: 12,
  },
  sizeInput: {
    width: 60,
    textAlign: 'center',
    fontWeight: '600',
  },
  button: {
    padding: 15,
    borderRadius: radius.controlInner,
    alignItems: 'center',
    marginBottom: 16
  },
  pane: {
    borderWidth: hairline,
    borderRadius: radius.surface,
    padding: 12,
    marginBottom: 24
  },
  pageSection: {
    borderBottomWidth: hairline,
    marginBottom: 16,
  },
  text: {
    fontSize: 16,
  }
});
