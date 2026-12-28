import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Keyboard, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppContext } from '../../app';
import { co3Version } from '../../constant';
import { onLibraryChanged } from '../../storage/dao/LibraryDAO';
import { hiddenFromScreenReader } from '../../utils/accessibility';
import { useBack } from '../../utils/useBack';
import { useEscape } from '../../utils/keyCommands';
import { fitsBeside, RAIL_WIDTH, setSidebar, useShell } from '../../utils/shell';
import { backdropColor, dialogShadow, hairline, mono, radius } from '../../utils/tokens';
import { useDisplaySettings } from '../../utils/useDisplaySettings';
import { useTextScale, useWindowWidth } from '../../utils/windowSize';
import Popover from '../common/Popover';
import DisplayOptions from './DisplayOptions';
import { PLACES } from './places';
import { forLog } from '../../web/hideFromLog';

const SLIDE = 260;

const Row = ({ icon, label, count, selected, sub, onPress, theme }) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [
      styles.row,
      sub && styles.subRow,
      (selected || pressed) && { backgroundColor: theme.inputBackground },
    ]}
    accessibilityRole="button"
    accessibilityState={{ selected }}
    accessibilityLabel={count == null ? label : `${label}, ${count}`}
  >
    {icon ? <Icon name={icon} size={22} color={selected ? theme.primaryColor : theme.iconColor} /> : null}
    <Text
      numberOfLines={1}
      style={[
        styles.rowText,
        sub && styles.subText,
        { color: selected ? theme.primaryColor : theme.textColor },
      ]}
    >
      {label}
    </Text>
    {count == null ? null : (
      <Text style={[styles.count, { color: theme.secondaryTextColor }]} maxFontSizeMultiplier={1.4}>
        {count}
      </Text>
    )}
  </Pressable>
);

const IconButton = React.forwardRef(({ icon, label, selected, onPress, theme }, ref) => (
  <Pressable
    ref={ref}
    onPress={onPress}
    style={({ pressed }) => [
      styles.iconButton,
      (selected || pressed) && { backgroundColor: theme.inputBackground },
    ]}
    accessibilityRole="button"
    accessibilityState={{ selected: !!selected }}
    accessibilityLabel={label}
  >
    <Icon name={icon} size={24} color={selected ? theme.primaryColor : theme.iconColor} />
  </Pressable>
));

/** The categories of the library with their numbers of works, kept up to date. */
const useCategories = libraryDAO => {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    if (!libraryDAO) return undefined;
    let latest = 0;
    let timer;
    const load = () => {
      latest += 1;
      const mine = latest;
      libraryDAO
        .getCollectionsWithCounts()
        .then(found => mine === latest && setCategories(found))
        .catch(err => console.error('Error loading the categories of the sidebar:', forLog(err)));
    };
    load();
    // An update check can add many works in a row.
    const stop = onLibraryChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(load, 100);
    });
    return () => {
      latest = -1;
      clearTimeout(timer);
      stop();
    };
  }, [libraryDAO]);
  return categories;
};

const Version = ({ theme }) => {
  const { t } = useTranslation();
  return (
    <View style={styles.footer}>
      <Pressable
        onPress={() => Linking.openURL('https://archiveofourown.org/donate')}
        style={[styles.donate, { backgroundColor: theme.buttonBackground }]}
        accessibilityRole="link"
      >
        <Text style={[styles.donateText, { color: theme.textColor }]}>
          {t('component_side_menu_donate_ao3')}
        </Text>
      </Pressable>
      <Text style={[styles.version, { color: theme.secondaryTextColor }]}>
        {t('screen_about_version', { co3Version })}
      </Text>
    </View>
  );
};

/**
 * The places of the app at the left of a wide window on a tablet, over the navigation. Whole, as
 * a rail of icons, or away. Where the window has no room for the whole of it beside a page,
 * it opens over the page until the reader has chosen. `covered`: a page has the window for
 * itself. `onOver(open)`: whether it lies over a page now.
 */
export default function Sidebar({ covered, goTo, onOver }) {
  const { currentTheme: theme, activeScreen, libraryDAO, selectedCollection } = useContext(AppContext);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { kind, inset, fullWidth } = useShell();
  const textScale = useTextScale();
  const beside = fitsBeside(useWindowWidth(), textScale);
  const settings = useDisplaySettings();
  const categories = useCategories(libraryDAO);

  // Over the page, where there is no room beside it.
  const [over, setOver] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsButton = useRef(null);
  useEffect(() => {
    if (kind !== 'rail' || beside || covered) setOver(false);
    if (kind !== 'rail' || covered) setOptionsOpen(false);
  }, [kind, beside, covered]);
  // A tapped notification can lead to another place.
  useEffect(() => {
    setOver(false);
    setOptionsOpen(false);
  }, [activeScreen]);

  useEscape(() => setOver(false), { active: over, blocks: true });
  useBack(() => setOver(false), over);
  useEffect(() => {
    onOver?.(over);
  }, [over, onOver]);

  const shown = !covered && inset > 0;
  const away = useSharedValue(shown ? 0 : 1);
  useEffect(() => {
    away.value = withTiming(shown ? 0 : 1, { duration: SLIDE });
  }, [shown, away]);
  // Its last width, so that it does not shrink while it slides away.
  const width = useRef(inset);
  if (inset > 0) width.current = inset;
  // The camera of an Android tablet can lie at this edge.
  const shift = width.current + insets.left + 1;
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: -shift * away.value }] }), [shift]);

  const open = useCallback(
    (place, category = null) => {
      Keyboard.dismiss();
      setOver(false);
      goTo(place, category);
    },
    [goTo],
  );

  if (kind === 'bar') return null;

  const unfold = () => (beside ? setSidebar('full') : setOver(true));
  // The categories stand here from two on.
  const inCategory = activeScreen === 'library' && categories.length > 1 ? selectedCollection : null;
  const total = categories.reduce((sum, category) => sum + category.count, 0);

  const whole = (
    <ScrollView
      key={`whole ${textScale}`}
      style={styles.fill}
      contentContainerStyle={[styles.whole, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <View style={styles.head}>
          <Text style={[styles.name, { color: theme.textColor }]} accessibilityRole="header" numberOfLines={1}>
            {t('general_app_name')}
          </Text>
          <IconButton
            icon="menu-open"
            label={t('sidebar_fold')}
            onPress={() => (over ? setOver(false) : setSidebar('rail'))}
            theme={theme}
          />
        </View>
        {PLACES.map(place => (
          <React.Fragment key={place.key}>
            <Row
              icon={place.icon}
              label={t(place.label)}
              count={place.key === 'library' ? total : undefined}
              selected={activeScreen === place.key && !(place.key === 'library' && inCategory)}
              onPress={() => open(place.key)}
              theme={theme}
            />
            {place.key === 'library' && categories.length > 1
              ? categories.map(category => (
                  <Row
                    key={category.name}
                    sub
                    label={category.name}
                    count={category.count}
                    selected={inCategory === category.name}
                    onPress={() => open('library', category.name)}
                    theme={theme}
                  />
                ))
              : null}
          </React.Fragment>
        ))}
      </View>
      <View style={[styles.options, { borderTopColor: theme.borderColor }]}>
        <DisplayOptions {...settings} currentTheme={theme} compact />
        <Version theme={theme} />
        <Pressable
          onPress={() => {
            setOver(false);
            setSidebar('hidden');
          }}
          style={styles.hide}
          accessibilityRole="button"
        >
          <Text style={[styles.version, { color: theme.primaryColor }]}>{t('sidebar_hide')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );

  const rail = (
    <ScrollView
      key={`rail ${textScale}`}
      style={styles.fill}
      contentContainerStyle={[styles.rail, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.icons}>
        <IconButton icon="menu" label={t('sidebar_unfold')} onPress={unfold} theme={theme} />
        {PLACES.map(place => (
          <IconButton
            key={place.key}
            icon={place.icon}
            label={t(place.label)}
            selected={activeScreen === place.key}
            onPress={() => open(place.key)}
            theme={theme}
          />
        ))}
      </View>
      <View style={styles.icons}>
        <IconButton
          ref={optionsButton}
          icon="tune"
          label={t('component_side_menu_title')}
          onPress={() => setOptionsOpen(true)}
          theme={theme}
        />
      </View>
    </ScrollView>
  );

  const panel = { backgroundColor: theme.cardBackground, borderColor: theme.borderColor };
  return (
    <>
      <Animated.View
        style={[styles.sidebar, panel, { width: width.current + insets.left, paddingLeft: insets.left }, slide]}
        pointerEvents={shown ? 'auto' : 'none'}
        {...hiddenFromScreenReader(!shown || over)}
      >
        {width.current === RAIL_WIDTH ? rail : whole}
      </Animated.View>
      {over ? (
        <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={() => setOver(false)}>
          <Pressable
            style={[StyleSheet.absoluteFill, styles.backdrop]}
            onPress={() => setOver(false)}
            accessibilityRole="button"
            accessibilityLabel={t('general_close')}
          />
          <View style={[styles.sidebar, styles.over, panel, { width: fullWidth + insets.left, paddingLeft: insets.left }]}>{whole}</View>
        </View>
      ) : null}
      <Popover
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        anchorRef={optionsButton}
        side="right"
        theme={theme}
      >
        <View style={styles.popover}>
          <DisplayOptions {...settings} currentTheme={theme} compact />
          <Version theme={theme} />
        </View>
      </Popover>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sidebar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRightWidth: hairline,
  },
  over: dialogShadow,
  backdrop: { backgroundColor: backdropColor },
  whole: { flexGrow: 1, justifyContent: 'space-between', paddingHorizontal: 12 },
  rail: { flexGrow: 1, justifyContent: 'space-between', alignItems: 'center' },
  icons: { gap: 8 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    marginBottom: 8,
  },
  name: { flex: 1, fontSize: 20, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.controlInner,
    marginBottom: 2,
    cursor: 'pointer',
  },
  subRow: { minHeight: 38, paddingLeft: 46 },
  rowText: { flex: 1, fontSize: 16, fontWeight: '500' },
  subText: { fontSize: 15, fontWeight: '400' },
  count: { ...mono, fontSize: 12 },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.controlInner,
    cursor: 'pointer',
  },
  options: { borderTopWidth: hairline, marginTop: 20, paddingTop: 16, paddingHorizontal: 4 },
  popover: { padding: 16 },
  footer: { gap: 8, marginTop: 4 },
  donate: { paddingVertical: 10, borderRadius: radius.controlInner, alignItems: 'center', cursor: 'pointer' },
  donateText: { fontSize: 14, fontWeight: '600' },
  hide: { minHeight: 32, justifyContent: 'center', cursor: 'pointer' },
  version: { textAlign: 'center', fontSize: 12 },
});
