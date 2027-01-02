import React, { useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import Popover from '../common/Popover';
import { MenuRow, MenuTitle } from '../common/MenuRow';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Toast from 'react-native-toast-message';
import CategorySelectionModal from '../WorkScreen/CategorySelectionModal';
import { confirmRemoval } from '../WorkScreen/confirmRemoval';
import { RateLimitedError } from '../../web/ao3Pace';
import { Ao3Refusal } from '../../web/other/ao3Answer';
import { markForLater } from '../../web/other/markedLater';
import { bookmark } from '../../web/other/bookmarks';
import { askBookmarkVisibility } from '../../web/other/bookmarkVisibility';
import { normalizeWorkData } from '../../storage/dao/WorkDAO';
import { loadCategories } from '../../storage/categories';
import { useTranslation } from 'react-i18next';
import { useDialogInsets } from '../../utils/dialogInsets';
import { IS_TABLET } from '../../utils/tablet';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';
import { forLog } from '../../web/hideFromLog';

const QuickActionsModal = ({
  isOpen,
  onClose,
  // A menu at this place, on a tablet; without it a dialog.
  anchorRef,
  work,
  theme,
  libraryDAO,
  workDAO,
}) => {
  // Both null until they are known.
  const [inLibrary, setInLibrary] = useState(null);
  const [categories, setCategories] = useState(null);
  const known = inLibrary !== null && categories !== null;
  // "Add" was tapped before that.
  const [addTapped, setAddTapped] = useState(false);
  const [categoryAction, setCategoryAction] = useState(null);
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  const { t } = useTranslation();
  const dialogInsets = useDialogInsets();

  // Both again each time it opens: they may have changed since. "Add" waits for the new answers, and one to an
  // earlier question counts no more.
  useEffect(() => {
    let latest = true;
    if (isOpen) {
      setCategories(null);
      setShowCategoryModal(false);
    }
    loadCategories().then(names => latest && setCategories(names));
    return () => {
      latest = false;
    };
  }, [isOpen]);

  useEffect(() => {
    let latest = true;
    const checkLibraryStatus = async () => {
      try {
        const isInLib = await libraryDAO.isInLibrary(work.id);
        if (latest) setInLibrary(isInLib);
      } catch (error) {
        console.error('Error checking library status:', forLog(error));
        // "Add" can be tried all the same, and says so if it fails.
        if (latest) setInLibrary(before => before ?? false);
      }
    };
    if (isOpen) setInLibrary(before => before || null);
    checkLibraryStatus();
    return () => {
      latest = false;
    };
  }, [libraryDAO, work, isOpen]);

  const showCategorySelection = async (action = 'add') => {
    if (action === 'remove') {
      await libraryDAO.remove(work.id);
      setInLibrary(false);
      return false;
    }

    if (categories.length === 1) {
      await addToLibrary(categories[0]);
      return false;
    }

    setCategoryAction('add');
    setShowCategoryModal(true);
    return true;
  };

  const addToLibrary = async collection => {
    try {
      const existingWork = await workDAO.get(work.id);
      if (!existingWork) {
        await workDAO.add(normalizeWorkData(work));
      }

      await libraryDAO.add(work.id, collection);
      setInLibrary(true);
    } catch (error) {
      console.error('Error adding to library:', forLog(error));
      // The caller tells the reader.
      throw error;
    }
  };

  const handleAddToLibrary = useCallback(async () => {
    if (inLibrary) {
      // Asked while this dialog is open: iOS drops an alert shown while one is closing.
      if (!(await confirmRemoval(t))) return;
      onClose();
      try {
        await libraryDAO.remove(work.id);
        setInLibrary(false);
        Toast.show({
          type: 'success',
          text1: t(
            'component_quick_actions_toast_library_remove_success_title',
          ),
          text2: t('component_quick_actions_toast_library_remove_success_sub'),
        });
      } catch (error) {
        console.error('Error removing from library:', forLog(error));
        Toast.show({
          type: 'error',
          text1: t('component_quick_actions_toast_library_remove_failed_title'),
          text2: t('component_quick_actions_toast_library_remove_failed_sub'),
        });
      }
    } else if (!known) {
      setAddTapped(true);
    } else if (categories.length === 1) {
      onClose();
      try {
        await addToLibrary(categories[0]);
        setInLibrary(true);
        Toast.show({
          type: 'success',
          text1: t('component_quick_actions_toast_library_add_success_title'),
          text2: t('component_quick_actions_toast_library_add_success_sub'),
        });
      } catch {
        Toast.show({
          type: 'error',
          text1: t('component_quick_actions_toast_library_add_failed_title'),
          text2: t('component_quick_actions_toast_library_add_failed_sub'),
        });
      }
    } else {
      setCategoryAction('add');
      setShowCategoryModal(true);
    }
  }, [inLibrary, categories, known, work, workDAO, libraryDAO]);

  // By now the dialog can be closed, or its button can say that the work is in the library.
  useEffect(() => {
    if (!addTapped || (isOpen && !known)) return;
    setAddTapped(false);
    if (isOpen && !inLibrary) handleAddToLibrary();
  }, [addTapped, isOpen, known, inLibrary, handleAddToLibrary]);

  // The messages that are meant for the reader; the others are for a developer.
  const reasonOf = error =>
    error instanceof Ao3Refusal || error.message === t('ao3_page_unknown') ? error.message : null;

  const handleMarkForLater = () => {
    onClose();
    markForLater(work)
      .then(() => {
        Toast.show({
          type: 'success',
          text1: t('component_quick_actions_toast_mark_later_success_title'),
          text2: t('component_quick_actions_toast_mark_later_success_sub'),
        });
      })
      .catch(error => {
        // The notice of the pause says when to try again.
        if (error instanceof RateLimitedError) return;
        Toast.show({
          type: 'error',
          text1: t('component_quick_actions_toast_mark_later_failed_title'),
          text2: reasonOf(error) ?? t('component_quick_actions_toast_mark_later_failed_sub'),
        });
      });
  };

  const handleCategorySelect = async collection => {
    setShowCategoryModal(false);
    onClose();
    try {
      await addToLibrary(collection);
      setInLibrary(true);
      Toast.show({
        type: 'success',
        text1: t('component_quick_actions_toast_library_add_success_title'),
      });
    } catch {
      Toast.show({
        type: 'error',
        text1: t('component_quick_actions_toast_library_add_failed_title'),
        text2: t('component_quick_actions_toast_library_add_failed_sub'),
      });
    }
  };

  const handleBookmark = async () => {
    onClose();

    const choice = await askBookmarkVisibility();
    if (!choice) return;
    bookmark(work, choice)
      .then(() => {
        Toast.show({
          type: 'success',
          text1: t('component_quick_actions_toast_bookmark_success_title'),
          text2: t('component_quick_actions_toast_bookmark_success_sub'),
        });
      })
      .catch(error => {
        if (error instanceof RateLimitedError) return;
        Toast.show({
          type: 'error',
          text1: t('component_quick_actions_toast_bookmark_failed_title'),
          text2: reasonOf(error) ?? t('component_quick_actions_toast_bookmark_failed_sub'),
        });
      });
  };

  if (!work) return null;

  const add = () => {
    handleAddToLibrary().then(willShowModal => {
      if (willShowModal === false) onClose();
    });
  };

  if (anchorRef) {
    return (
      <Popover visible={isOpen} onClose={onClose} anchorRef={anchorRef} side="start" width={280} theme={theme}>
        <View style={styles.menu}>
          <MenuTitle theme={theme}>
            {showCategoryModal ? t('component_quick_actions_add_collection') : work.title}
          </MenuTitle>
          {showCategoryModal ? (
            categories.map(category => (
              <MenuRow key={category} label={category} theme={theme} onPress={() => handleCategorySelect(category)} />
            ))
          ) : (
            <>
              {inLibrary ? null : (
                <MenuRow
                  icon="add"
                  label={t('component_quick_actions_button_library_add')}
                  trailing={categories?.length > 1 ? 'chevron-right' : undefined}
                  theme={theme}
                  onPress={add}
                />
              )}
              <MenuRow
                icon="schedule"
                label={t('component_quick_actions_button_mark_later')}
                theme={theme}
                onPress={handleMarkForLater}
              />
              <MenuRow
                icon="bookmark"
                label={t('component_quick_actions_button_bookmark')}
                theme={theme}
                onPress={handleBookmark}
              />
              {inLibrary ? (
                <>
                  <View style={[styles.rule, { backgroundColor: theme.borderColor }]} />
                  <MenuRow
                    icon="remove"
                    label={t('component_quick_actions_button_library_remove')}
                    color={theme.warningTextColor}
                    theme={theme}
                    onPress={add}
                  />
                </>
              ) : null}
            </>
          )}
        </View>
      </Popover>
    );
  }

  return (
    <Modal
      visible={isOpen}
      animationType="fade"
      transparent={true}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />

        <View
          style={[styles.modalContainerWrapper, IS_TABLET && { paddingVertical: dialogInsets.top }]}
          pointerEvents="box-none"
        >
          <View style={styles.modalContainer}>
            <View
              style={[styles.modal, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}
              onAccessibilityEscape={onClose}
            >
              <View
                style={[
                  styles.header,
                  { borderBottomColor: theme.borderColor },
                ]}
              >
                <Text
                  style={[styles.title, { color: theme.textColor }]}
                  numberOfLines={2}
                  accessibilityRole="header"
                >
                  {work.title}
                </Text>
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel={t('general_close')}
                >
                  <Icon name="close" size={24} color={theme.iconColor} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    {
                      backgroundColor: theme.inputBackground,
                    },
                  ]}
                  onPress={add}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Icon
                    name={inLibrary ? 'remove' : 'add'}
                    size={24}
                    color={inLibrary ? theme.warningTextColor : theme.primaryColor}
                  />
                  <Text
                    style={[
                      styles.actionButtonText,
                      { color: inLibrary ? theme.warningTextColor : theme.primaryColor },
                    ]}
                  >
                    {inLibrary
                      ? t('component_quick_actions_button_library_remove')
                      : t('component_quick_actions_button_library_add')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    {
                      backgroundColor: theme.inputBackground,
                    },
                  ]}
                  onPress={handleMarkForLater}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Icon name="schedule" size={24} color={theme.primaryColor} />
                  <Text style={[styles.actionButtonText, { color: theme.primaryColor }]}>
                    {t('component_quick_actions_button_mark_later')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    {
                      backgroundColor: theme.inputBackground,
                    },
                  ]}
                  onPress={handleBookmark}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Icon name="bookmark" size={24} color={theme.primaryColor} />
                  <Text style={[styles.actionButtonText, { color: theme.primaryColor }]}>
                    {t('component_quick_actions_button_bookmark')}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </View>
      </SafeAreaView>

      <CategorySelectionModal
        visible={showCategoryModal}
        // Not shown before they are loaded, but drawn with the dialog.
        categories={categories ?? []}
        onSelect={handleCategorySelect}
        onCancel={() => setShowCategoryModal(false)}
        theme={theme}
        title={t('component_quick_actions_add_collection')}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  menu: { paddingVertical: 4 },
  rule: { height: hairline, marginVertical: 4 },
  overlay: {
    flex: 1,
    position: 'relative',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: backdropColor,
  },
  modalContainerWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: '80%',
    maxWidth: 480,
    flexShrink: 1,
    marginVertical: 16,
  },
  scroll: {
    flexGrow: 0,
  },
  modal: {
    flexShrink: 1,
    borderRadius: radius.surface,
    padding: 0,
    borderWidth: hairline,
    ...dialogShadow,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: hairline,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    marginRight: 12,
  },
  closeButton: {
    padding: 4,
  },
  content: {
    padding: 20,
    gap: 12,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.controlInner,
  },
  actionButtonText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 12,
  },
});

export default QuickActionsModal;