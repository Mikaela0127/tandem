import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { WebView } from 'react-native-webview';
import AccessibleSlider from '../../components/common/AccessibleSlider';
import {
  DOWNLOAD_WHILE_READING,
  getJsonSettings,
  saveJsonSettings,
  UPDATE_INTERVALS,
  UPDATE_RESTRICTIONS,
} from '../../storage/jsonSettings';
import {
  AUTOMATIC,
  AUTOMATIC_BLACK,
  choiceFor,
  isAutomatic,
  themeOption,
  themeOptions,
} from '../../utils/themeChoice';
import { column, IS_MAC, IS_TABLET } from '../../utils/tablet';
import { hairline, radius, switchColors } from '../../utils/tokens';
import CustomDropdown from '../../components/common/CustomDropdown';
import Segmented from '../../components/common/Segmented';
import { getFlagImage } from '../../utils/FlagUtils';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { useTranslation } from 'react-i18next';
import {
  availableLanguages,
  changeLanguage,
} from '../../storage/LanguageManager';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DEFAULT_CATEGORY, loadCategories } from '../../storage/categories';
import BackButton from '../../components/common/BackButton';

// The Mac's panel goes by Apple's own names for kinds of files: with none it knows, every file
// could be chosen.
const FONT_FILES = IS_MAC ? ['public.truetype-ttf-font', 'public.opentype-font'] : ['font/ttf', 'font/otf'];

const PreferencesScreen = ({ route }) => {
  const {
    currentTheme,
    settingsDAO,
    setScreens,
    setTheme,
    viewMode,
    setViewMode,
    onRestartOnboarding,
  } = route.params;
  const navigation = useNavigation();

  // DB Settings State
  const [fontSize, setFontSize] = useState(1.0);
  const [useCustomSize, setUseCustomSize] = useState(false);
  const [font, setFont] = useState('');
  const [fontFamily, setFontFamily] = useState('');
  const [useCustomFont, setUseCustomFont] = useState(false);
  const [theme, setLocalTheme] = useState(route.params.theme ?? currentTheme.name);
  const [localViewMode, setLocalViewMode] = useState('full');

  // JSON Settings State
  const [preferDesc, setPreferDesc] = useState(false);
  const [allowSelect, setAllowSelect] = useState(false);
  const [downloadOnUpdate, setDownloadOnUpdate] = useState(false);
  const [downloadWhileReading, setDownloadWhileReading] = useState(0);
  const [preferHtml, setPreferHtml] = useState(false);
  const [showStatusBadge, setShowStatusBadge] = useState(false);
  const [syncBookmarksToLibrary, setSyncBookmarksToLibrary] = useState(false);
  const [syncBookmarksToLibraryCategory, setSyncBookmarksToLibraryCategory] =
    useState(DEFAULT_CATEGORY);
  const [showChapterDate, setShowChapterDate] = useState(false);
  const [compactNotifications, setCompactNotifications] = useState(false);
  const [updateTime, setUpdateTime] = useState(1440);
  const [updateRestriction, setUpdateRestriction] = useState(3);
  const [categories, setCategories] = useState();

  const { t, i18n } = useTranslation(); // i18n is reactive

  // Beside this page the sidebar of a tablet has the same two settings.
  useEffect(() => {
    if (route.params.theme) setLocalTheme(route.params.theme);
  }, [route.params.theme]);
  useEffect(() => {
    if (viewMode) setLocalViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    loadSettings();
    loadCategories().then(setCategories);
  }, []);

  const loadSettings = async () => {
    try {
      // Load Database Settings (Appearance)
      const dbSettings = await settingsDAO.getSettings();
      if (dbSettings) {
        setFontSize(dbSettings.fontSize || 1.0);
        setUseCustomSize(dbSettings.useCustomSize || false);
        setFont(dbSettings.font || '');
        setFontFamily(dbSettings.fontFamily || 'Helvetica');
        setUseCustomFont(dbSettings.useCustomFont || false);
        setLocalTheme(dbSettings.theme || 'light');
        setLocalViewMode(dbSettings.viewMode || 'full');
      }

      // Load JSON Settings (Functional)
      const jsonSettings = await getJsonSettings();
      if (jsonSettings) {
        setShowChapterDate(jsonSettings.showChapterDate || false);
        setCompactNotifications(jsonSettings.compactNotifications || false);
        setUpdateTime(jsonSettings.time || 1440);

        setPreferDesc(jsonSettings.showFullDescription || false);
        setPreferHtml(jsonSettings.preferHtml || false);
        setShowStatusBadge(jsonSettings.showStatusBadge || false);

        setAllowSelect(jsonSettings.allowSelectingText || false);
        setDownloadWhileReading(jsonSettings.downloadWhileReading || 0);
        setDownloadOnUpdate(jsonSettings.downloadOnUpdate || false);

        // Handle array wrapper for restriction
        const restriction = Array.isArray(jsonSettings.updateRestriction)
          ? jsonSettings.updateRestriction[0]
          : jsonSettings.updateRestriction;
        setUpdateRestriction(restriction !== undefined ? restriction : 3);

        setSyncBookmarksToLibrary(jsonSettings.addBookmarksToCategory);
        setSyncBookmarksToLibraryCategory(jsonSettings.bookmarksCategory);
      }
    } catch (error) {
      console.error('Error loading settings:', error);
    }
  };

  const saveDbSettings = async newSettings => {
    try {
      const settings = await settingsDAO.getSettings();
      const updatedSettings = { ...settings, ...newSettings };
      await settingsDAO.saveSettings(updatedSettings);
    } catch (error) {
      console.error('Error saving DB settings:', error);
    }
  };

  const saveJsonSettingsData = async newSettings => {
    try {
      // Fetch fresh settings to prevent overwriting other fields
      const currentSettings = await getJsonSettings();
      const updatedSettings = { ...currentSettings, ...newSettings };
      await saveJsonSettings(updatedSettings);
    } catch (error) {
      console.error('Error saving JSON settings:', error);
    }
  };

  // --- Handlers ---

  const handleFontSizeChange = value => {
    const clampedValue = Math.min(Math.max(value, 0.5), 3);
    setFontSize(clampedValue);
    saveDbSettings({ fontSize: clampedValue });
  };

  const toggleCustomSize = () => {
    const newValue = !useCustomSize;
    setUseCustomSize(newValue);
    saveDbSettings({ useCustomSize: newValue });
  };

  const handleFontChange = async () => {
    const [picked] = await pick({ type: FONT_FILES });
    if (!picked || !picked.name) return;

    keepLocalCopy({
      destination: 'cachesDirectory',
      files: [{ uri: picked.uri, fileName: picked.name }],
    }).then(([dest]) => {
      const tempFontFamily = picked.name
        .replace(/\.(?=.*\.)/g, '')
        .split('.')[0]
        // Letters of every script stay, for the name shown here; the reader page gives
        // a name that is not plain ASCII one of its own.
        .replace(/[\s!-,./:-@[-^`{-~]/g, '');

      setFont(dest.localUri);
      setFontFamily(tempFontFamily);
      saveDbSettings({ fontFamily: tempFontFamily, font: dest.localUri });
    });
  };

  const toggleCustomFont = () => {
    const newValue = !useCustomFont;
    setUseCustomFont(newValue);
    saveDbSettings({ useCustomFont: newValue });
  };

  const handleThemeChange = newTheme => {
    setLocalTheme(newTheme);
    saveDbSettings({ theme: newTheme });
    if (setTheme) setTheme(newTheme);
  };

  const handleViewModeChange = newMode => {
    setLocalViewMode(newMode);
    saveDbSettings({ viewMode: newMode });
    if (setViewMode) setViewMode(newMode);
  };

  const handleShowChapterDate = () => {
    const newValue = !showChapterDate;
    setShowChapterDate(newValue);
    saveJsonSettingsData({ showChapterDate: newValue });
  };

  const handleCompactNotifications = () => {
    const newValue = !compactNotifications;
    setCompactNotifications(newValue);
    saveJsonSettingsData({ compactNotifications: newValue });
  };

  const handlePreferDesc = () => {
    const newValue = !preferDesc;
    setPreferDesc(newValue);
    saveJsonSettingsData({ showFullDescription: newValue });
  };

  const handleAllowSelect = () => {
    const newValue = !allowSelect;
    setAllowSelect(newValue);
    saveJsonSettingsData({ allowSelectingText: newValue });
  };

  const handlePreferHtml = () => {
    const newValue = !preferHtml;
    setPreferHtml(newValue);
    saveJsonSettingsData({ preferHtml: newValue });
  };

  const handleShowStatusBadge = () => {
    const newValue = !showStatusBadge;
    setShowStatusBadge(newValue);
    saveJsonSettingsData({ showStatusBadge: newValue });
  };

  const handleSyncBookmarksToLibrary = () => {
    const newValue = !syncBookmarksToLibrary;
    setSyncBookmarksToLibrary(newValue);
    saveJsonSettingsData({ addBookmarksToCategory: newValue });
  };

  const handleUpdateBookmarkCategoryChange = value => {
    setSyncBookmarksToLibraryCategory(value);
    saveJsonSettingsData({ bookmarksCategory: value });
  };

  const handleUpdateTimeChange = value => {
    setUpdateTime(value);
    saveJsonSettingsData({ time: value });
  };

  const handleUpdateRestrictionChange = value => {
    setUpdateRestriction(value);
    saveJsonSettingsData({ updateRestriction: [value] });
  };

  const handleDownloadWhileReadinChange = value => {
    setDownloadWhileReading(value);
    saveJsonSettingsData({ downloadWhileReading: value });
  };

  const handleDownloadOnUpdateChange = () => {
    const newValue = !downloadOnUpdate;
    setDownloadOnUpdate(newValue);
    saveJsonSettingsData({ downloadOnUpdate: newValue });
  };

  const handleLanguageChange = async lng => {
    await changeLanguage(lng);
  };

  const handleRestartOnboarding = () => {
    Alert.alert(
      t('screen_preferences_onboarding_title'),
      t('screen_preferences_onboarding_text'),
      [
        { text: t('general_cancel'), style: 'cancel' },
        {
          text: t('general_restart'),
          style: 'destructive',
          onPress: async () => {
            await saveJsonSettingsData({ finishedOnboarding: false });
            if (onRestartOnboarding) {
              onRestartOnboarding();
            } else {
              onBack();
            }
          },
        },
      ],
    );
  };

  // --- HTML Preview ---

  const sampleHtml = useMemo(() => {
    return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        ${
          useCustomFont
            ? `@font-face {font-family: '${fontFamily}'; src: url('${font}')}`
            : ''
        }

        body {
          font-family: ${
            useCustomFont
              ? `'${fontFamily}'`
              : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
          };
          line-height: 1.6;
          padding: 20px;
          background-color: ${currentTheme.backgroundColor};
          color: ${currentTheme.textColor};
          font-size: ${useCustomSize ? fontSize + 'em' : '1em'};
        }
        h1 { 
          color: ${currentTheme.textColor};
          border-bottom: 2px solid ${currentTheme.primaryColor};
          padding-bottom: 8px;
        }
        p { 
          color: ${currentTheme.textColor};
          margin-bottom: 12px;
        }
        a { 
          color: ${currentTheme.primaryColor};
        }
        blockquote {
          border-left: 4px solid ${currentTheme.primaryColor};
          background-color: ${currentTheme.inputBackground};
          padding: 16px;
          margin: 16px 0;
          border-radius: 4px;
        }
      </style>
    </head>
    <body>
      <h1>${t('screen_preferences_sample_title')}</h1>
      <p>${t('screen_preferences_sample_text')}</p>
      <blockquote>
        <p>${t('screen_preferences_sample_blockquotes')}</p>
      </blockquote>
      <p>${t('screen_preferences_sample_end')}</p>
    </body>
    </html>
  `;
  }, [currentTheme, useCustomSize, fontSize, useCustomFont, fontFamily, font]);

  function onBack() {
    navigation.goBack();
  }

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
          {
            borderBottomColor: currentTheme.borderColor,
            backgroundColor: currentTheme.headerBackground,
          },
        ]}
      >
        <BackButton onPress={onBack} color={currentTheme.iconColor} page={{ outside: 20, content: 0 }} />
        <Text
          style={[
            styles.title,
            { color: currentTheme.textColor },
            { fontWeight: '600' },
          ]}
          accessibilityRole="header"
        >
          {/* On a tablet the list with the name of the page stands beside it. */}
          {t(IS_TABLET ? 'screen_more_nav_preference' : 'screen_preferences_title')}
        </Text>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={column}>
        <View
          style={[
            styles.section,
            { borderBottomColor: currentTheme.borderColor },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Icon name="language" size={20} color={currentTheme.iconColor} />
            <Text
              style={[{ color: currentTheme.textColor }, styles.sectionTitle]}
              accessibilityRole="header"
            >
              {t('screen_preferences_title_general')}
            </Text>
          </View>

          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_language')}
            </Text>
            <CustomDropdown
              selectedValue={i18n.language}
              onValueChange={handleLanguageChange}
              theme={currentTheme}
              style={{ marginTop: 8 }}
              accessibilityLabel={t('screen_preferences_label_language')}
            >
              {availableLanguages.map(lang => (
                <CustomDropdown.Item
                  key={lang.code}
                  label={lang.label}
                  value={lang.code}
                  image={lang.flag ? getFlagImage(lang.flag) : null}
                />
              ))}
            </CustomDropdown>
          </View>
        </View>

        {/* READER SETTINGS */}
        <View
          style={[
            styles.section,
            { borderBottomColor: currentTheme.borderColor },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Icon name="menu-book" size={20} color={currentTheme.iconColor} />
            <Text
              style={[{ color: currentTheme.textColor }, styles.sectionTitle]}
              accessibilityRole="header"
            >
              {t('screen_preferences_title_reader')}
            </Text>
          </View>

          <View
            style={[
              styles.previewContainer,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <WebView
              originWhitelist={['*']}
              source={{ html: sampleHtml }}
              allowFileAccess={true}
              style={{ height: 180, backgroundColor: 'transparent' }}
              scalesPageToFit={true}
              bounces={false}
              nestedScrollEnabled={true}
            />
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_custom_size')}
              </Text>
              <Switch
                value={useCustomSize}
                onValueChange={toggleCustomSize}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_custom_size')}
              />
            </View>
          </View>

          {useCustomSize && (
            <View
              style={[
                styles.settingItem,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_font_size_text', {
                  size: fontSize.toFixed(1),
                })}
              </Text>
              <View style={styles.sliderContainer}>
                <AccessibleSlider
                  style={styles.slider}
                  minimumValue={0.5}
                  maximumValue={3}
                  step={0.1}
                  value={fontSize}
                  onValueChange={handleFontSizeChange}
                  minimumTrackTintColor={currentTheme.accentFill}
                  maximumTrackTintColor={currentTheme.borderColor}
                  thumbTintColor={currentTheme.accentFill}
                  accessibilityLabel={t('screen_preferences_label_font_size')}
                  valueText={fontSize.toFixed(1)}
                  onStep={step => handleFontSizeChange(Math.round(fontSize * 10 + step) / 10)}
                />
                <Text
                  style={[{ color: currentTheme.textColor }, styles.sizeInput]}
                >
                  {fontSize.toFixed(1)}
                </Text>
              </View>
            </View>
          )}

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_custom_font')}
              </Text>
              <Switch
                value={useCustomFont}
                onValueChange={toggleCustomFont}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_custom_font')}
              />
            </View>
          </View>

          {useCustomFont && (
            <View
              style={[
                styles.settingItem,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.viewModeSelectButton,
                  {
                    backgroundColor: currentTheme.buttonBackground,
                    paddingBottom: 0,
                    marginHorizontal: 0,
                    borderColor: currentTheme.borderColor,
                    alignContent: 'center',
                  },
                ]}
                activeOpacity={0.3}
                onPress={handleFontChange}
                accessibilityRole="button"
                accessibilityLabel={`${t('screen_preferences_label_font')}, ${fontFamily}`}
              >
                <Text
                  style={[{ color: currentTheme.textColor }, styles.settingText]}
                >
                  {fontFamily}
                </Text>
                <Icon
                  name={'chevron-right'}
                  size={24}
                  style={{
                    color: currentTheme.placeholderColor,
                    marginLeft: 'auto',
                  }}
                />
              </TouchableOpacity>
            </View>
          )}

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_show_date')}
              </Text>
              <Switch
                value={showChapterDate}
                onValueChange={handleShowChapterDate}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_show_date')}
              />
            </View>
          </View>
          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
              { borderBottomWidth: 0 },
            ]}
          >
            <View style={[styles.switchContainer]}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_allow_text_select')}
              </Text>
              <Switch
                value={allowSelect}
                onValueChange={handleAllowSelect}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_allow_text_select')}
              />
            </View>
          </View>
        </View>

        {/* APPEARANCE SETTINGS */}
        <View
          style={[
            styles.section,
            { borderBottomColor: currentTheme.borderColor },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Icon name="palette" size={20} color={currentTheme.iconColor} />
            <Text
              style={[{ color: currentTheme.textColor }, styles.sectionTitle]}
              accessibilityRole="header"
            >
              {t('screen_preferences_title_appearance')}
            </Text>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_theme')}
            </Text>
            <Segmented
              theme={currentTheme}
              options={themeOptions(t)}
              value={themeOption(theme)}
              onChange={option => handleThemeChange(choiceFor(option, theme))}
            />
            {isAutomatic(theme) && (
              <View style={[styles.switchContainer, styles.themeSwitch]}>
                <Text
                  style={[{ color: currentTheme.textColor }, styles.settingText]}
                >
                  {t('screen_preferences_setting_black_at_night')}
                </Text>
                <Switch
                  value={theme === AUTOMATIC_BLACK}
                  onValueChange={on =>
                    handleThemeChange(on ? AUTOMATIC_BLACK : AUTOMATIC)
                  }
                  {...switchColors(currentTheme)}
                  accessibilityLabel={t('screen_preferences_setting_black_at_night')}
                />
              </View>
            )}
          </View>

          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_view_mode')}
            </Text>
            <Segmented
              theme={currentTheme}
              options={[
                { value: 'full', label: t('screen_preferences_label_view_mode_full') },
                { value: 'med', label: t('screen_preferences_label_view_mode_med') },
                { value: 'small', label: t('screen_preferences_label_view_mode_small') },
              ]}
              value={localViewMode}
              onChange={handleViewModeChange}
            />
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_show_full_desc')}
              </Text>
              <Switch
                value={preferDesc}
                onValueChange={handlePreferDesc}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_show_full_desc')}
              />
            </View>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_prefer_html')}
              </Text>
              <Switch
                value={preferHtml}
                onValueChange={handlePreferHtml}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_prefer_html')}
              />
            </View>
          </View>
          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
              { borderBottomWidth: 0 },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_show_status_badge')}
              </Text>
              <Switch
                value={showStatusBadge}
                onValueChange={handleShowStatusBadge}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_show_status_badge')}
              />
            </View>
          </View>
        </View>

        {/* UPDATE & NOTIFICATION SETTINGS */}
        <View
          style={[styles.section, { borderColor: currentTheme.borderColor }]}
        >
          <View style={styles.sectionHeader}>
            <Icon name="update" size={20} color={currentTheme.iconColor} />
            <Text
              style={[{ color: currentTheme.textColor }, styles.sectionTitle]}
              accessibilityRole="header"
            >
              {t('screen_preferences_title_update')}
            </Text>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_compact_notifications')}
              </Text>
              <Switch
                value={compactNotifications}
                onValueChange={handleCompactNotifications}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_compact_notifications')}
              />
            </View>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_check_frequency')}
            </Text>
            <CustomDropdown
              selectedValue={updateTime}
              onValueChange={handleUpdateTimeChange}
              theme={currentTheme}
              style={{ marginTop: 8 }}
              accessibilityLabel={t('screen_preferences_label_check_frequency')}
            >
              {Object.values(UPDATE_INTERVALS).map(interval => (
                <CustomDropdown.Item
                  key={interval.value}
                  label={t(interval.label)}
                  value={interval.value}
                />
              ))}
            </CustomDropdown>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_sync_bookmarks')}
              </Text>
              <Switch
                value={syncBookmarksToLibrary}
                onValueChange={handleSyncBookmarksToLibrary}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_sync_bookmarks')}
              />
            </View>
            {syncBookmarksToLibrary && (
              <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
                <Text
                  style={[{ color: currentTheme.textColor }, styles.settingText]}
                >
                  {t('screen_preferences_label_bookmarks_category')}
                </Text>
                <CustomDropdown
                  // A category renamed or deleted up to 0.1.5 may still be stored here.
                  selectedValue={
                    categories.includes(syncBookmarksToLibraryCategory)
                      ? syncBookmarksToLibraryCategory
                      : DEFAULT_CATEGORY
                  }
                  onValueChange={handleUpdateBookmarkCategoryChange}
                  theme={currentTheme}
                  style={{ marginTop: 8 }}
                  accessibilityLabel={t('screen_preferences_label_bookmarks_category')}
                >
                  {categories.map(category => (
                    <CustomDropdown.Item
                      key={category}
                      label={category}
                      value={category}
                    />
                  ))}
                </CustomDropdown>
              </View>
            )}
          </View>

          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_network_restriction')}
            </Text>
            <CustomDropdown
              selectedValue={updateRestriction}
              onValueChange={handleUpdateRestrictionChange}
              theme={currentTheme}
              style={{ marginTop: 8 }}
              accessibilityLabel={t('screen_preferences_label_network_restriction')}
            >
              {Object.values(UPDATE_RESTRICTIONS).map(restriction => (
                <CustomDropdown.Item
                  key={restriction.value}
                  label={t(restriction.label)}
                  value={restriction.value}
                />
              ))}
            </CustomDropdown>
          </View>
        </View>

        <View style={[styles.section, { borderBottomWidth: 0 }]}>
          <View style={styles.sectionHeader}>
            <Icon name="download" size={20} color={currentTheme.iconColor} />
            <Text
              style={[{ color: currentTheme.textColor }, styles.sectionTitle]}
              accessibilityRole="header"
            >
              {t('screen_preferences_title_download')}
            </Text>
          </View>

          <View
            style={[
              styles.settingItem,
              { borderBottomColor: currentTheme.borderColor },
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_download_update')}
              </Text>
              <Switch
                value={downloadOnUpdate}
                onValueChange={handleDownloadOnUpdateChange}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_download_update')}
              />
            </View>
          </View>
          <View style={[styles.settingItem, { borderBottomWidth: 0 }]}>
            <Text
              style={[{ color: currentTheme.textColor }, styles.settingText]}
            >
              {t('screen_preferences_label_download_while_reading')}
            </Text>
            <CustomDropdown
              selectedValue={downloadWhileReading}
              onValueChange={handleDownloadWhileReadinChange}
              theme={currentTheme}
              style={{ marginTop: 8 }}
              accessibilityLabel={t('screen_preferences_label_download_while_reading')}
            >
              {Object.values(DOWNLOAD_WHILE_READING).map(restriction => (
                <CustomDropdown.Item
                  key={restriction.value}
                  label={t(restriction.label)}
                  value={restriction.value}
                />
              ))}
            </CustomDropdown>
          </View>
        </View>

        {/* RESTART ONBOARDING */}
        <View
          style={[styles.section, { borderBottomWidth: 0, marginBottom: 8 }]}
        >
          <TouchableOpacity
            style={[
              styles.restartButton,
              {
                backgroundColor: currentTheme.inputBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
            onPress={handleRestartOnboarding}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Icon name="replay" size={20} color={currentTheme.iconColor} />
            <View style={styles.restartButtonContent}>
              <Text
                style={[
                  { color: currentTheme.textColor },
                  { fontSize: 16, marginBottom: 2 },
                ]}
              >
                {t('screen_preferences_onboarding_button_title')}
              </Text>
              <Text
                style={{ fontSize: 13, color: currentTheme.secondaryTextColor }}
              >
                {t('screen_preferences_onboarding_button_text')}
              </Text>
            </View>
            <Icon
              name="chevron-right"
              size={20}
              color={currentTheme.placeholderColor}
            />
          </TouchableOpacity>
        </View>
      </ScrollView>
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
    padding: 20,
    paddingBottom: 10,
    paddingTop: 10,
    borderBottomWidth: hairline,
  },
  title: {
    fontSize: 24,
    marginLeft: 16,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  section: {
    marginBottom: 24,
    paddingBottom: 24,
    borderBottomWidth: hairline,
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
  previewContainer: {
    borderRadius: radius.surface,
    marginBottom: 20,
    overflow: 'hidden',
    borderWidth: hairline,
  },
  settingItem: {
    paddingVertical: 16,
    borderBottomWidth: hairline,
  },
  settingText: {
    flexShrink: 1,
    fontSize: 16,
    marginBottom: 12,
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  themeSwitch: { marginTop: 16 },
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
  viewModeSelectButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.controlInner,
    marginHorizontal: 1,
    borderWidth: hairline,
    flexDirection: "row"
  },
  restartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radius.controlInner,
    borderWidth: hairline,
  },
  restartButtonContent: {
    flex: 1,
  },
});

export default PreferencesScreen;
