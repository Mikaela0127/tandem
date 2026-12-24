import React, { useEffect, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { co3Version } from '../../constant';
import { useTranslation } from 'react-i18next';
import Segmented from '../common/Segmented';
import { useDialogInsets } from '../../utils/dialogInsets';
import {
  backdropColor,
  dialogShadow,
  hairline,
  radius,
  switchColors,
} from '../../utils/tokens';
import { AUTOMATIC, choiceFor, themeOption, themeOptions } from '../../utils/themeChoice';
import { bottomSheet } from '../../utils/tablet';

const SideMenu = ({
  isOpen,
  onClose,
  theme,
  setTheme,
  isIncognitoMode,
  toggleIncognitoMode,
  viewMode,
  setViewMode,
  currentTheme,
}) => {
  const [localTheme, setLocalTheme] = useState(theme);
  const [localIncognito, setLocalIncognito] = useState(isIncognitoMode);
  const [localViewMode, setLocalViewMode] = useState(viewMode);

  const { t } = useTranslation();
  const { left, right } = useDialogInsets();

  useEffect(() => {
    setLocalTheme(theme);
    setLocalIncognito(isIncognitoMode);
    setLocalViewMode(viewMode);
  }, [theme, isIncognitoMode, viewMode]);

  const getThemeIcon = () => {
    switch (themeOption(localTheme)) {
      case AUTOMATIC:
        return 'brightness-auto';
      case 'light':
        return 'wb-sunny';
      case 'dark':
        return 'brightness-3';
      case 'black':
        return 'brightness-1';
      default:
        return 'wb-sunny';
    }
  };

  const handleThemeChange = newTheme => {
    const previousTheme = localTheme;
    setLocalTheme(newTheme);

    try {
      if (setTheme) setTheme(newTheme);
    } catch (error) {
      setLocalTheme(previousTheme);
    }
  };

  const handleViewModeChange = newMode => {
    const previousMode = localViewMode;
    setLocalViewMode(newMode);

    try {
      if (setViewMode) setViewMode(newMode);
    } catch (error) {
      setLocalViewMode(previousMode);
    }
  };

  const handleIncognitoToggle = () => {
    const previousState = localIncognito;
    const newState = !localIncognito;
    setLocalIncognito(newState);

    try {
      if (toggleIncognitoMode) toggleIncognitoMode();
    } catch (error) {
      setLocalIncognito(previousState);
    }
  };

  return (
    <Modal
      visible={isOpen}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlayContainer}>
        <Pressable style={styles.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View style={styles.menuLayout} pointerEvents="box-none">
          <View
            style={[
              styles.sideMenu,
              bottomSheet,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
                paddingLeft: left,
                paddingRight: right,
              },
            ]}
            onAccessibilityEscape={onClose}
          >
            <View
              style={[
                styles.header,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
                {t('component_side_menu_title')}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('general_close')}
              >
                <Icon name="close" size={24} color={currentTheme.iconColor} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.content}
              contentContainerStyle={styles.contentContainer}
              showsVerticalScrollIndicator={false}
            >
              <View
                style={[
                  styles.section,
                  { borderBottomColor: currentTheme.borderColor },
                ]}
              >
                <View style={styles.sectionHeader}>
                  <Icon
                    name={getThemeIcon()}
                    size={20}
                    color={currentTheme.iconColor}
                  />
                  <Text
                    style={[
                      styles.sectionTitle,
                      { color: currentTheme.textColor },
                    ]}
                    accessibilityRole="header"
                  >
                    {t('screen_preferences_label_theme')}
                  </Text>
                </View>
                <Segmented
                  theme={currentTheme}
                  options={themeOptions(t)}
                  value={themeOption(localTheme)}
                  onChange={option => handleThemeChange(choiceFor(option, localTheme))}
                />
              </View>

              <View
                style={[
                  styles.section,
                  { borderBottomColor: currentTheme.borderColor },
                ]}
              >
                <View style={styles.sectionHeader}>
                  <Icon
                    name="view-module"
                    size={20}
                    color={currentTheme.iconColor}
                  />
                  <Text
                    style={[
                      styles.sectionTitle,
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

              <View
                style={[
                  styles.section,
                  {
                    borderBottomColor: currentTheme.borderColor,
                    borderBottomWidth: 0,
                  },
                ]}
              >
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
            </ScrollView>

            <View
              style={[
                styles.footer,
                { borderTopColor: currentTheme.borderColor },
              ]}
            >
              <View style={styles.supportSection}>
                <View style={styles.supportContainer}>
                  <TouchableOpacity
                    style={[
                      styles.supportButton,
                      { backgroundColor: currentTheme.accentFill },
                    ]}
                    onPress={() =>
                      Linking.openURL('https://archiveofourown.org/donate')
                    }
                    accessibilityRole="link"
                  >
                    <Text
                      style={[
                        styles.supportButtonText,
                        { color: currentTheme.onAccent },
                      ]}
                    >
                      {t('component_side_menu_donate_ao3')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              <Text
                style={[
                  styles.version,
                  { color: currentTheme.secondaryTextColor },
                ]}
              >
                {t('screen_about_version', { co3Version: co3Version })}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlayContainer: {
    flex: 1,
    position: 'relative',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: backdropColor,
  },
  menuLayout: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sideMenu: {
    width: '100%',
    maxHeight: '90%',
    borderTopLeftRadius: radius.surface,
    borderTopRightRadius: radius.surface,
    borderWidth: hairline,
    borderBottomWidth: 0,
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
    fontSize: 20,
    fontWeight: '600',
  },
  content: {
    flexGrow: 0,
  },
  contentContainer: {
    padding: 20,
  },
  section: {
    marginBottom: 20,
    paddingBottom: 20,
    borderBottomWidth: hairline,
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
  footer: {
    padding: 20,
    borderTopWidth: hairline,
  },
  supportSection: {
    marginBottom: 12,
  },
  supportContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  supportButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.controlInner,
    alignItems: 'center',
  },
  supportButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  version: {
    textAlign: 'center',
    fontSize: 12,
  },
});

export default SideMenu;