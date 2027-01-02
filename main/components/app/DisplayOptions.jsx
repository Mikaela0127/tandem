import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import Segmented from '../common/Segmented';
import { hairline, switchColors } from '../../utils/tokens';
import { AUTOMATIC, choiceFor, themeOption, themeOptions } from '../../utils/themeChoice';

const THEME_ICONS = {
  [AUTOMATIC]: 'brightness-auto',
  light: 'wb-sunny',
  dark: 'brightness-3',
  black: 'brightness-1',
};

/**
 * The settings of the menu: theme, size of the cards, incognito mode. `compact` for a
 * narrow sidebar: smaller, and icons for the themes.
 */
const DisplayOptions = ({
  theme,
  setTheme,
  isIncognitoMode,
  setIsIncognitoMode,
  viewMode,
  setViewMode,
  currentTheme,
  compact = false,
}) => {
  const section = [
    styles.section,
    { borderBottomColor: currentTheme.borderColor },
    compact && styles.compactSection,
  ];
  const [localTheme, setLocalTheme] = useState(theme);
  const [localIncognito, setLocalIncognito] = useState(isIncognitoMode);
  const [localViewMode, setLocalViewMode] = useState(viewMode);

  const { t } = useTranslation();

  // Grows with each change that could not be stored: what is stored shows again.
  const [refused, setRefused] = useState(0);

  useEffect(() => {
    setLocalTheme(theme);
    setLocalIncognito(isIncognitoMode);
    setLocalViewMode(viewMode);
  }, [theme, isIncognitoMode, viewMode, refused]);

  const change = async (setLocal, save, value) => {
    setLocal(value);
    const stored = await save(value);
    if (!stored) setRefused(count => count + 1);
    return stored;
  };

  const handleThemeChange = newTheme => change(setLocalTheme, setTheme, newTheme);

  const handleViewModeChange = newMode => change(setLocalViewMode, setViewMode, newMode);

  // Nobody should read on in the belief that it leaves no trace. A toast would lie under the menu.
  const handleIncognitoToggle = async () => {
    if (await change(setLocalIncognito, setIsIncognitoMode, !localIncognito)) return;
    Alert.alert(t('component_side_menu_incognito_switch'), t('glossary_save_failed'));
  };

  return (
    <>
      <View style={section}>
        <View style={[styles.sectionHeader, compact && styles.compactHeader]}>
          <Icon
            name={THEME_ICONS[themeOption(localTheme)]}
            size={20}
            color={currentTheme.iconColor}
          />
          <Text
            style={[
              styles.sectionTitle,
              compact && styles.compactTitle,
              { color: currentTheme.textColor },
            ]}
            accessibilityRole="header"
          >
            {t('screen_preferences_label_theme')}
          </Text>
        </View>
        <Segmented
          theme={currentTheme}
          options={
            compact
              ? themeOptions(t).map(option => ({ ...option, icon: THEME_ICONS[option.value] }))
              : themeOptions(t)
          }
          value={themeOption(localTheme)}
          onChange={option => handleThemeChange(choiceFor(option, localTheme))}
        />
      </View>

      <View style={section}>
        <View style={[styles.sectionHeader, compact && styles.compactHeader]}>
          <Icon
            name="view-module"
            size={20}
            color={currentTheme.iconColor}
          />
          <Text
            style={[
              styles.sectionTitle,
              compact && styles.compactTitle,
              { color: currentTheme.textColor },
            ]}
            accessibilityRole="header"
          >
            {t('screen_preferences_label_view_mode')}
          </Text>
        </View>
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

      <View style={[section, styles.lastSection]}>
        <View style={styles.switchContainer}>
          <View style={styles.switchLeft}>
            <Icon
              name={localIncognito ? 'visibility-off' : 'visibility'}
              size={20}
              color={currentTheme.iconColor}
            />
            <Text
              style={[
                styles.switchText,
                compact && styles.compactTitle,
                { color: currentTheme.textColor },
              ]}
            >
              {t('component_side_menu_incognito_switch')}
            </Text>
          </View>
          <Switch
            value={localIncognito}
            onValueChange={handleIncognitoToggle}
            accessibilityLabel={t('component_side_menu_incognito_switch')}
            {...switchColors(currentTheme)}
          />
        </View>
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  section: {
    marginBottom: 20,
    paddingBottom: 20,
    borderBottomWidth: hairline,
  },
  lastSection: {
    borderBottomWidth: 0,
  },
  compactSection: {
    marginBottom: 14,
    paddingBottom: 0,
    borderBottomWidth: 0,
  },
  compactHeader: {
    marginBottom: 8,
  },
  compactTitle: {
    flexShrink: 1,
    fontSize: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  switchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  switchText: {
    fontSize: 16,
    marginLeft: 8,
  },
});

export default DisplayOptions;
