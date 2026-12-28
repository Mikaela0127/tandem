import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { categoryName, DEFAULT_CATEGORY, loadCategories, withDefaultCategory } from '../../storage/categories';
import { moveBookmarksCategory } from '../../storage/jsonSettings';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { column, IS_TABLET } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import BackButton from '../../components/common/BackButton';
import { forLog } from '../../web/hideFromLog';

export default function CategoryScreen({ route }) {
  const { currentTheme, setScreens, libraryDAO } = route.params;

  const [categories, setCategories] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState('');
  const textScale = useTextScale();

  const { t } = useTranslation();

  useEffect(() => {
    loadCategories().then(setCategories);
  }, []);

  async function saveCategories(categoriesToSave) {
    try {
      await AsyncStorage.setItem(
        'Categories',
        JSON.stringify(categoriesToSave),
      );
    } catch (error) {
      console.error('Error saving categories:', forLog(error));
    }
  }

  async function addCategories() {
    const newCategoryName = findValidName();
    const updated = [...categories, newCategoryName];
    setCategories(updated);
    await saveCategories(updated);
  }

  function findValidName(name = undefined, count = 0) {
    if (!name && count > 0) {
      name = t('screen_category_new_category_count', { count: count });
    } else if (!name) {
      name = t('screen_category_new_category');
    }

    const testName = count === 0 ? name : `${name} ${count}`;
    if (categories.includes(testName)) {
      return findValidName(name, count + 1);
    }
    return testName;
  }

  function showDeleteConfirmation(category) {
    Alert.alert(
      t('screen_category_delete_title'),
      t('screen_category_delete_message', { category: category }),
      [
        { text: t('general_cancel'), onPress: () => {}, style: 'cancel' },
        {
          text: t('general_delete'),
          onPress: () => removeCategories(category),
          style: 'destructive',
        },
      ],
      { cancelable: false },
    );
  }

  async function removeCategories(removedCategory) {
    const updated = categories.filter(category => category !== removedCategory);
    setCategories(updated);
    await saveCategories(updated);
    // First, for an update check that runs meanwhile and adds new bookmarks.
    await moveBookmarksCategory(removedCategory, DEFAULT_CATEGORY);
    await libraryDAO.deleteCollection(removedCategory);
  }

  async function updateCategory(oldName, newName) {
    // As the list will say it: works under another spelling would be in no category.
    const trimmedName = categoryName(newName.trim());

    if (!trimmedName || trimmedName === oldName) {
      setEditingId(null);
      setEditValue('');
      return;
    }

    if (
      categories.some(
        cat =>
          cat.toLowerCase() === trimmedName.toLowerCase() && cat !== oldName,
      )
    ) {
      Alert.alert(
        t('screen_category_duplicate_title'),
        t('screen_category_duplicate_message', { trimmedName: trimmedName }),
        [{ text: t('general_ok'), onPress: () => {} }],
      );
      return;
    }

    // Renaming the default category moves its works to the new name; an empty one stays.
    const updated = withDefaultCategory(
      categories.map(cat => (cat === oldName ? trimmedName : cat)),
    );
    setCategories(updated);

    await saveCategories(updated);
    await moveBookmarksCategory(oldName, trimmedName);

    await libraryDAO.renameCollection(oldName, trimmedName);

    setEditingId(null);
    setEditValue('');
  }
  function startEditing(category) {
    setEditingId(category);
    setEditValue(category);
  }

  const styles = StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: currentTheme?.backgroundColor,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    title: {
      fontSize: 20,
      fontWeight: '600',
      color: currentTheme?.textColor,
    },
    container: {
      flex: 1,
      padding: 16,
    },
    categoryItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 12,
      borderWidth: hairline,
      borderRadius: radius.inset,
      borderColor: currentTheme?.borderColor,
      backgroundColor: currentTheme?.cardBackground,
      gap: 12,
    },
    categoryInput: {
      flex: 1,
      fontSize: 16,
      color: currentTheme?.textColor,
      padding: 8,
      borderRadius: radius.controlInner,
      borderWidth: 1,
      borderColor: currentTheme?.primaryColor,
      backgroundColor: currentTheme?.inputBackground,
    },
    categoryText: {
      flex: 1,
      fontSize: 16,
      color: currentTheme?.textColor,
      paddingVertical: 8,
    },
    iconButton: {
      padding: 8,
      justifyContent: 'center',
      alignItems: 'center',
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 12,
      paddingHorizontal: 16,
      marginVertical: 16,
      borderRadius: radius.controlInner,
      backgroundColor: currentTheme?.accentFill,
      gap: 8,
    },
    addButtonText: {
      color: currentTheme?.onAccent,
      fontSize: 16,
      fontWeight: '600',
    },
    emptyState: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 32,
    },
    emptyText: {
      fontSize: 16,
      color: currentTheme?.secondaryTextColor,
      textAlign: 'center',
    },
  });

  const navigation = useNavigation();

  function onBack() {
    navigation.goBack();
  }

  return (
    <SafeAreaView key={textScale} style={styles.safeArea}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <BackButton onPress={onBack} color={currentTheme?.textColor} page={{ header: 16, gap: 12, outside: 16, content: 0 }} />
          <Text style={styles.title} accessibilityRole="header">{t('screen_category_title')}</Text>
        </View>
      </View>

      <ScrollView automaticallyAdjustKeyboardInsets={IS_TABLET} style={styles.container} contentContainerStyle={column} keyboardShouldPersistTaps="handled">
        {categories.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>
              {t('screen_category_empty')}
            </Text>
          </View>
        ) : (
          categories.map(category => (
            <View key={category} style={styles.categoryItem}>
              {editingId === category ? (
                <>
                  <TextInput
                    style={styles.categoryInput}
                    value={editValue}
                    onChangeText={setEditValue}
                    onSubmitEditing={() => updateCategory(category, editValue)}
                    placeholder={t('screen_category_name')}
                    placeholderTextColor={currentTheme?.placeholderColor}
                    autoFocus
                    accessibilityLabel={t('screen_category_name')}
                  />
                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={() => updateCategory(category, editValue)}
                    accessibilityRole="button"
                    accessibilityLabel={t('general_save')}
                  >
                    <Icon
                      name="check"
                      size={24}
                      color={currentTheme?.primaryColor}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={() => {
                      setEditingId(null);
                      setEditValue('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('general_cancel')}
                  >
                    <Icon
                      name="close"
                      size={24}
                      color={currentTheme?.secondaryTextColor}
                    />
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={styles.categoryText}>{category}</Text>
                  <TouchableOpacity
                    style={styles.iconButton}
                    onPress={() => startEditing(category)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('general_edit')} ${category}`}
                  >
                    <Icon
                      name="edit"
                      size={24}
                      color={currentTheme?.textColor}
                    />
                  </TouchableOpacity>
                  {/* The works of a deleted category go to the default one. */}
                  {category !== DEFAULT_CATEGORY && (
                    <TouchableOpacity
                      style={styles.iconButton}
                      onPress={() => showDeleteConfirmation(category)}
                      accessibilityRole="button"
                      accessibilityLabel={`${t('general_delete')} ${category}`}
                    >
                      <Icon name="delete" size={24} color={currentTheme?.warningTextColor} />
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>
          ))
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <TouchableOpacity
          style={[styles.addButton, column]}
          onPress={addCategories}
          accessibilityRole="button"
        >
          <Icon name="add" size={24} color={currentTheme?.onAccent} />
          <Text style={styles.addButtonText}>
            {t('screen_category_new_category')}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}