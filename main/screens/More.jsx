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
import { useOwnTitle } from '../utils/shell';
import { column, IS_TABLET } from '../utils/tablet';
import SidebarButton from '../components/app/SidebarButton';
import MoreSplit from './MoreSplit';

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
      { screen: 'TranslationSettings', label: 'screen_more_nav_translation', icon: 'translate' },
      { screen: 'WordReplacer', label: 'screen_more_nav_word-replacer', icon: 'find-replace' },
      { screen: 'Categories', label: 'screen_more_nav_categories', icon: 'category' },
      { screen: 'Statistics', label: 'screen_more_nav_stats', icon: 'bar-chart' },
    ],
  },
  {
    title: 'Tandem',
    items: [
      { screen: 'Preferences', label: 'screen_more_nav_preference', icon: 'settings' },
      { screen: 'Storage', label: 'screen_more_nav_data', icon: 'storage' },
      { screen: 'Help', label: 'screen_more_nav_help', icon: 'help' },
      { screen: 'About', label: 'screen_more_nav_about', icon: 'info' },
    ],
  },
];

/** The entries by topic. `selected` is the page that is open beside them, on a tablet. */
export const MoreList = ({ currentTheme, onPress, selected }) => {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const ownTitle = useOwnTitle();

  const list = (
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
                  item.screen === selected && { backgroundColor: currentTheme.buttonBackground },
                ]}
                onPress={() => onPress(item.screen)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t(item.label)}
                accessibilityState={selected ? { selected: item.screen === selected } : undefined}
              >
                <Icon
                  name={item.icon}
                  size={22}
                  color={item.screen === selected ? currentTheme.primaryColor : currentTheme.iconColor}
                />
                <Text
                  style={[
                    styles.menuText,
                    { color: item.screen === selected ? currentTheme.primaryColor : currentTheme.textColor },
                  ]}
                >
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
  if (!ownTitle) return list;

  return (
    <View style={[styles.mainContent, { backgroundColor: currentTheme.backgroundColor }]}>
      <View style={[styles.header, column]}>
        <SidebarButton theme={currentTheme} />
        <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('navigation_more')}
        </Text>
      </View>
      {list}
    </View>
  );
};

const MoreScreen = ({ pages, barHeight, databaseObj, setJsonSettings, ...rest }) => {
  const navigation = useNavigation();
  // One set for all of the pages; each takes what it needs.
  const params = {
    ...rest,
    databaseObj,
    db: databaseObj,
    onRestartOnboarding: () => {
      setJsonSettings(prev => ({ ...prev, finishedOnboarding: false }));
    },
  };

  const open = screen => navigation.push(screen, params);

  useEffect(() => {
    if (IS_TABLET) return undefined;
    const subscription = DeviceEventEmitter.addListener('doubleTap', () => open('Preferences'));
    return () => subscription.remove();
  }, []);

  if (IS_TABLET) {
    return <MoreSplit list={MoreList} pages={pages} params={params} barHeight={barHeight} />;
  }
  return <MoreList currentTheme={rest.currentTheme} onPress={open} />;
};

const styles = StyleSheet.create({
  mainContent: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  title: {
    flex: 1,
    fontSize: 24,
    fontWeight: '600',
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
