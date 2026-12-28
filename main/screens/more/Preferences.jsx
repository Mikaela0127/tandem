import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  updateJsonSettings,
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
import { column, IS_TABLET } from '../../utils/tablet';
import { hairline, radius, switchColors } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';
import { setup } from '../../web/updater';
import { chooseFont, takeFont } from '../../reader/fontFile';
import { patchReaderSettings, useReaderSettings } from '../../reader/readerSettings';
import { typeStyles } from '../../reader/typeCss';
import { usePageType } from '../../reader/usePageType';
import CustomDropdown from '../../components/common/CustomDropdown';
import Segmented from '../../components/common/Segmented';
import { getFlagImage } from '../../utils/FlagUtils';
import { useTranslation } from 'react-i18next';
import {
  availableLanguages,
  changeLanguage,
} from '../../storage/LanguageManager';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DEFAULT_CATEGORY, loadCategories } from '../../storage/categories';
import BackButton from '../../components/common/BackButton';
import { forLog } from '../../web/hideFromLog';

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

  // Size and font belong to the reader, whose own tools change them too.
  const readerSettings = useReaderSettings();
  const { size: fontSize, customSize: useCustomSize, fontFile: useCustomFont, fontFamily } = readerSettings;

  // DB Settings State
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
      console.error('Error loading settings:', forLog(error));
    }
  };

  const saveDbSettings = async newSettings => {
    try {
      await settingsDAO.updateSettings(newSettings);
    } catch (error) {
      console.error('Error saving DB settings:', forLog(error));
    }
  };

  // --- Handlers ---

  const handleFontSizeChange = value => patchReaderSettings({ size: value });

  const toggleCustomSize = () => patchReaderSettings({ customSize: !useCustomSize });

  const toggleCustomFont = () => (useCustomFont ? patchReaderSettings({ fontFile: false }) : takeFont(t));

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
    updateJsonSettings({ showChapterDate: newValue });
  };

  const handleCompactNotifications = () => {
    const newValue = !compactNotifications;
    setCompactNotifications(newValue);
    updateJsonSettings({ compactNotifications: newValue });
  };

  const handlePreferDesc = () => {
    const newValue = !preferDesc;
    setPreferDesc(newValue);
    updateJsonSettings({ showFullDescription: newValue });
  };

  const handleAllowSelect = () => {
    const newValue = !allowSelect;
    setAllowSelect(newValue);
    updateJsonSettings({ allowSelectingText: newValue });
  };

  const handlePreferHtml = () => {
    const newValue = !preferHtml;
    setPreferHtml(newValue);
    updateJsonSettings({ preferHtml: newValue });
  };

  const handleShowStatusBadge = () => {
    const newValue = !showStatusBadge;
    setShowStatusBadge(newValue);
    updateJsonSettings({ showStatusBadge: newValue });
  };

  const handleSyncBookmarksToLibrary = () => {
    const newValue = !syncBookmarksToLibrary;
    setSyncBookmarksToLibrary(newValue);
    updateJsonSettings({ addBookmarksToCategory: newValue });
  };

  const handleUpdateBookmarkCategoryChange = value => {
    setSyncBookmarksToLibraryCategory(value);
    updateJsonSettings({ bookmarksCategory: value });
  };

  // Android goes on by the schedule that it has until it is given another.
  const reschedule = async change => {
    await updateJsonSettings(change);
    await setup((await getJsonSettings()).time);
  };

  const handleUpdateTimeChange = value => {
    setUpdateTime(value);
    reschedule({ time: value });
  };

  const handleUpdateRestrictionChange = value => {
    setUpdateRestriction(value);
    reschedule({ updateRestriction: [value] });
  };

  const handleDownloadWhileReadinChange = value => {
    setDownloadWhileReading(value);
    updateJsonSettings({ downloadWhileReading: value });
  };

  const handleDownloadOnUpdateChange = () => {
    const newValue = !downloadOnUpdate;
    setDownloadOnUpdate(newValue);
    updateJsonSettings({ downloadOnUpdate: newValue });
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
            await updateJsonSettings({ finishedOnboarding: false });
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

  // The page of the preview follows the text settings as an open chapter does.
  const preview = useRef(null);
  const [previewsLoaded, setPreviewsLoaded] = useState(0);
  const typeCss = usePageType(preview, previewsLoaded, readerSettings, useTextScale());
  // The page is made with what holds then, and told of later changes.
  const latestTypeCss = useRef(typeCss);
  latestTypeCss.current = typeCss;
  const sampleHtml = useMemo(() => {
    return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body {
          background-color: ${currentTheme.backgroundColor};
          color: ${currentTheme.textColor};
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
      ${typeStyles(latestTypeCss.current)}
      <style>
        html body {
          max-width: none;
          padding: 20px;
        }
      </style>
    </head>
    <body>
      <div id="workskin">
        <div class="userstuff">
          <h1>${t('screen_preferences_sample_title')}</h1>
          <p>${t('screen_preferences_sample_text')}</p>
          <blockquote>
            <p>${t('screen_preferences_sample_blockquotes')}</p>
          </blockquote>
          <p>${t('screen_preferences_sample_end')}</p>
        </div>
      </div>
    </body>
    </html>
  `;
  }, [currentTheme, t]);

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
              ref={preview}
              originWhitelist={['*']}
              source={{ html: sampleHtml }}
              onLoadEnd={() => setPreviewsLoaded(count => count + 1)}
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
                onPress={() => chooseFont(t)}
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
            ]}
          >
            <View style={styles.switchContainer}>
              <Text
                style={[{ color: currentTheme.textColor }, styles.settingText]}
              >
                {t('screen_preferences_setting_side_taps')}
              </Text>
              <Switch
                value={readerSettings.sideTaps}
                onValueChange={sideTaps => patchReaderSettings({ sideTaps })}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_side_taps')}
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
                {t('screen_preferences_setting_keep_on')}
              </Text>
              <Switch
                value={readerSettings.keepOn}
                onValueChange={keepOn => patchReaderSettings({ keepOn })}
                {...switchColors(currentTheme)}
                accessibilityLabel={t('screen_preferences_setting_keep_on')}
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
