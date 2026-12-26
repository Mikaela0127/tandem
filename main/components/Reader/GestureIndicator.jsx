// What the reader shows while fingers are at work on the page: how far a pull or a swipe has come,
// and the size that two fingers ask for. It keeps that to itself: the whole reader would be drawn
// anew for every step of a finger otherwise.
import React, { useImperativeHandle, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { PULL_THRESHOLD, SWIPE_THRESHOLD } from '../../reader/gestureScript';
import { hairline, mono, radius } from '../../utils/tokens';
import { useChapterTitle, useCurrentTitles } from '../WorkScreen/useChapterTitle';

// The names stand in a narrow place: with very large text they would be cut off.
const MAX_FONT_SCALE = 1.4;

// A ring that fills with the way of the finger, around an arrow.
const Ring = ({ progress, size, strokeWidth, color, icon, iconSize, theme }) => {
  const r = (size - strokeWidth) / 2;
  const circumference = r * 2 * Math.PI;
  return (
    <View style={[styles.ring, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={theme.cardBackground} />
        <Circle
          stroke={color}
          fill="transparent"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - circumference * progress}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Icon name={icon} size={iconSize} color={theme.primaryColor} style={styles.ringIcon} />
    </View>
  );
};

const Pull = ({ distance, bottom, theme }) => {
  const { t } = useTranslation();
  const progress = Math.min(distance / PULL_THRESHOLD, 1);
  return (
    <View
      style={[styles.pull, { opacity: Math.min(1, distance / (PULL_THRESHOLD * 0.5)), bottom }]}
      pointerEvents="none"
    >
      <Ring
        progress={progress}
        size={60}
        strokeWidth={5}
        color={theme.primaryColor}
        icon="arrow-upward"
        iconSize={28}
        theme={theme}
      />
      <Text style={[styles.pullText, { color: theme.textColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {progress < 1 ? t('reader_pull_up_next') : t('reader_release_next')}
      </Text>
    </View>
  );
};

const Swipe = ({ next, distance, title: name, titles, theme }) => {
  const { t } = useTranslation();
  const title = useChapterTitle(name, titles)?.shown ?? name;
  const progress = Math.min(distance / SWIPE_THRESHOLD, 1);
  const chapter = next ? t('screen_work_next_chapter') : t('reader_previous_chapter');
  const words = [styles.swipeText, { color: theme.textColor }];
  return (
    <View
      style={[styles.swipe, next ? styles.atRight : styles.atLeft, { opacity: Math.min(1, distance / (SWIPE_THRESHOLD * 0.5)) }]}
      pointerEvents="none"
    >
      <Ring
        progress={progress}
        size={52}
        strokeWidth={4}
        color={theme.accentFill}
        icon={next ? 'chevron-right' : 'chevron-left'}
        iconSize={30}
        theme={theme}
      />
      <View style={[styles.swipeWords, { backgroundColor: theme.backgroundColor }]}>
        <Text style={words} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {progress < 1 ? chapter : t('reader_release_open')}
        </Text>
        <Text style={[words, styles.swipeTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={3}>
          {title}
        </Text>
      </View>
    </View>
  );
};

const Size = ({ size, theme }) => (
  <View style={styles.middle} pointerEvents="none">
    <View style={[styles.size, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
      <Text style={[styles.sizeText, { color: theme.textColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {`${Math.round(size * 100)}%`}
      </Text>
    </View>
  </View>
);

/**
 * `ref` gets `show(what)`: { pull }, { swipe, next } with the distance of the finger, { size }, or
 * null when it is over. `bottom` is the height of what stands at the bottom of the reader, `titles`
 * how to translate the names of the chapters.
 */
export default function GestureIndicator({ ref, bottom, nextTitle, previousTitle, titles: givenTitles, theme }) {
  const [shown, setShown] = useState(null);
  const titles = useCurrentTitles(givenTitles);
  useImperativeHandle(ref, () => ({ show: setShown }), []);
  if (shown?.pull > 0) return <Pull distance={shown.pull} bottom={bottom} theme={theme} />;
  if (shown?.swipe > 0) {
    return (
      <Swipe
        distance={shown.swipe}
        next={shown.next}
        title={shown.next ? nextTitle : previousTitle}
        titles={titles}
        theme={theme}
      />
    );
  }
  if (shown?.size) return <Size size={shown.size} theme={theme} />;
  return null;
}

const styles = StyleSheet.create({
  ring: { alignItems: 'center', justifyContent: 'center' },
  ringIcon: { position: 'absolute' },
  pull: {
    position: 'absolute',
    left: 0,
    right: 0,
    // Fits the page's own bottom padding, so it does not cover the last lines. Large text can need two.
    minHeight: 92,
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pullText: { marginTop: 8, fontSize: 14, fontWeight: '500', textAlign: 'center' },
  // At the side from which the page has moved away.
  swipe: { position: 'absolute', top: '42%', width: 108, alignItems: 'center' },
  atRight: { right: 6 },
  atLeft: { left: 6 },
  // The lines of the page end under it.
  swipeWords: { marginTop: 4, paddingHorizontal: 6, paddingVertical: 4, borderRadius: radius.inset },
  swipeText: { fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  swipeTitle: { fontWeight: '700' },
  middle: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  size: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.control,
    borderWidth: hairline,
  },
  sizeText: { ...mono, fontSize: 22, fontWeight: '600' },
});
