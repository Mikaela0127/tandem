import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { fourSquareSymbols, fourSquareText } from '../../utils/fourSquare';
import { radius } from '../../utils/tokens';

const ICONS = {
  rating: {
    general: require('../../res/status/public/icon-general-public.png'),
    teen: require('../../res/status/public/icon-teen-public.png'),
    mature: require('../../res/status/public/icon-mature-public.png'),
    explicit: require('../../res/status/public/icon-explicite-public.png'),
    unknown: require('../../res/status/public/icon-unknown-public.png'),
  },
  category: {
    ff: require('../../res/status/relationship/icon-ff-relationships.png'),
    fm: require('../../res/status/relationship/icon-inter-relationships.png'),
    mm: require('../../res/status/relationship/icon-mm-relationships.png'),
    multi: require('../../res/status/relationship/icon-multiple-relationships.png'),
    gen: require('../../res/status/relationship/icon-none-relationships.png'),
    other: require('../../res/status/relationship/icon-other-relationships.png'),
    unknown: require('../../res/status/relationship/icon-unknown-relationships.png'),
  },
  warnings: {
    yes: require('../../res/status/warnings/icon-has-warning.png'),
    unspecified: require('../../res/status/warnings/icon-unspecified-warning.png'),
    external: require('../../res/status/warnings/icon-web-warning.png'),
    unknown: require('../../res/status/warnings/icon-unknown-warning.png'),
  },
  status: {
    complete: require('../../res/status/status/icon-done-status.png'),
    inProgress: require('../../res/status/status/icon-unfinished-status.png'),
    unknown: require('../../res/status/status/icon-unknown-status.png'),
  },
};

// AO3's four-square of a work: rating, category, warnings and completion.
const FourSquare = ({ work, size, theme, borderRadius = radius.icon, style }) => {
  const { t } = useTranslation();
  const symbols = fourSquareSymbols(work);
  const side = size / 2;

  // The squares overlap by a point, so no line shows between them.
  const square = (part, overlap) => {
    const box = [styles.square, { width: side, height: side }, overlap];
    const symbol = symbols[part];
    return symbol === null ? (
      <View style={[box, { backgroundColor: theme.inputBackground }]} />
    ) : (
      <Image source={ICONS[part][symbol]} style={box} />
    );
  };

  return (
    <View
      style={[styles.grid, { width: size, height: size, borderRadius }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={fourSquareText(work, t)}
    >
      <View style={styles.row}>
        {square('rating', styles.overlapBoth)}
        {square('category', styles.overlapBelow)}
      </View>
      <View style={styles.row}>
        {square('warnings', styles.overlapRight)}
        {square('status')}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  grid: { overflow: 'hidden' },
  row: { flexDirection: 'row' },
  square: { resizeMode: 'contain' },
  overlapBoth: { marginRight: -1, marginBottom: -1 },
  overlapBelow: { marginBottom: -1 },
  overlapRight: { marginRight: -1 },
});

export default FourSquare;
