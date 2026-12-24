import React, { useEffect } from 'react';
import {
  DeviceEventEmitter,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { hairline, radius } from '../utils/tokens';
import { column } from '../utils/tablet';

// Grouped by topic. The two names need no translation.
const GROUPS = [
  {
    title: 'AO3',
    items: [
      { screen: 'Account', label: 'screen_more_nav_account', icon: 'account-circle' },
      { screen: 'Bookmarks', label: 'screen_more_nav_bookmarks', icon: 'bookmarks' },
      { screen: 'ReadLater', label: 'screen_more_nav_later', icon: 'watch-later' },
      { screen: 'KudosHistory', label: 'screen_more_nav_kudos', icon: 'favorite' },
    ],
  },
  {
    titleKey: 'screen_more_group_reading',
    items: [
      { screen: 'Translation', label: 'screen_more_nav_translation', icon: 'translate' },
      { screen: 'Word Replacer', label: 'screen_more_nav_word-replacer', icon: 'find-replace' },
      { screen: 'Categories', label: 'screen_more_nav_categories', icon: 'category' },
      { screen: 'Statistics', label: 'screen_more_nav_stats', icon: 'bar-chart' },
    ],
  },
  {
    title: 'Tandem',
    items: [
      { screen: 'Preferences', label: 'screen_more_nav_preference', icon: 'settings' },
      { screen: 'Data and Storage', label: 'screen_more_nav_data', icon: 'storage' },
      { screen: 'Help', label: 'screen_more_nav_help', icon: 'help' },
      { screen: 'About', label: 'screen_more_nav_about', icon: 'info' },
    ],
  },
];

const MoreScreen = ({
  currentTheme,
  setScreens,
  screens,
  theme,
  setTheme,
  viewMode,
  setViewMode,
  isIncognitoMode,
  toggleIncognitoMode,
  settingsDAO,
  workDAO,
  libraryDAO,
  historyDAO,
  progressDAO,
  kudoHistoryDAO,
  databaseObj,
  chapterDAO,
  setJsonSettings,
  openTagSearch,
}) => {
  const navigation = useNavigation();

  const insets = useSafeAreaInsets();

  const { t } = useTranslation();

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('doubleTap', id => {
      handlePress('Preferences');
    });

    return () => {
      subscription.remove();
    };
  }, []);

  const handlePress = screenName => {
    switch (screenName) {
      case 'Preferences':
        navigation.push('Preferences', {
          currentTheme: currentTheme,
          theme: theme,
          setTheme: setTheme,
          viewMode: viewMode,
          setViewMode: setViewMode,
          isIncognitoMode: isIncognitoMode,
          toggleIncognitoMode: toggleIncognitoMode,
          settingsDAO: settingsDAO,
          setScreens: setScreens,
          onRestartOnboarding: () => {
            setJsonSettings(prev => ({ ...prev, finishedOnboarding: false }));
          },
        });
        break;
      case 'Translation':
        navigation.push('TranslationSettings');
        break;
      case 'Account':
        navigation.push('Account', {
          currentTheme: currentTheme,
          setScreens: setScreens,
        });
        break;
      case 'KudosHistory':
        navigation.push('KudosHistory', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          chapterDAO: chapterDAO,
        });
        break;
      case 'Bookmarks':
        navigation.push('Bookmarks', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          screens: screens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          chapterDAO: chapterDAO,
        });
        break;
      case 'ReadLater':
        navigation.push('ReadLater', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          screens: screens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          chapterDAO: chapterDAO,
        });
        break;
      case 'Categories':
        navigation.push('Categories', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
        });
        break;
      case 'Statistics':
        navigation.push('Statistics', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          databaseObj: databaseObj,
          openTagSearch: openTagSearch,
          chapterDAO: chapterDAO,
        });
        break;
      case 'Data and Storage':
        navigation.push('Storage', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          databaseObj: databaseObj,
        });
        break;
      case 'Word Replacer':
        navigation.push('WordReplacer', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          databaseObj: databaseObj,
        });
        break;
      case 'About':
        navigation.push('About', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
          db: databaseObj,
        });
        break;
      case 'Help':
        navigation.push('Help', {
          currentTheme: currentTheme,
          workDAO: workDAO,
          libraryDAO: libraryDAO,
          setScreens: setScreens,
          historyDAO: historyDAO,
          settingsDAO: settingsDAO,
          progressDAO: progressDAO,
          kudoHistoryDAO: kudoHistoryDAO,
        });
        break;
    }
    console.log(`${screenName} pressed`);
  };

  return (
    <ScrollView
      style={[
        styles.mainContent,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
      contentContainerStyle={[
        styles.contentContainer,
        // The bottom navigation lies over the end of the list.
        { paddingBottom: 96 + insets.bottom },
        column,
      ]}
    >
      {GROUPS.map(group => (
        <View key={group.titleKey ?? group.title} style={styles.group}>
          <Text
            style={[styles.groupTitle, { color: currentTheme.secondaryTextColor }]}
            accessibilityRole="header"
          >
            {group.title ?? t(group.titleKey)}
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            {group.items.map((item, index) => (
              <TouchableOpacity
                key={item.screen}
                style={[
                  styles.menuItem,
                  index > 0 && {
                    borderTopWidth: hairline,
                    borderTopColor: currentTheme.borderColor,
                  },
                ]}
                onPress={() => handlePress(item.screen)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t(item.label)}
              >
                <Icon name={item.icon} size={22} color={currentTheme.iconColor} />
                <Text style={[styles.menuText, { color: currentTheme.textColor }]}>
                  {t(item.label)}
                </Text>
                <Icon
                  name="chevron-right"
                  size={22}
                  color={currentTheme.placeholderColor}
                />
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  mainContent: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
  },
  group: {
    marginBottom: 20,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginLeft: 16,
  },
  card: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  menuText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    marginHorizontal: 14,
  },
});

export default MoreScreen;
