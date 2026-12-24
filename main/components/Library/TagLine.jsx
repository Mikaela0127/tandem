import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';

// More would not fit beside each other in any card.
const TRIED = 8;
const LINE = 16;
const PADDING = 4;

/**
 * The first tags of a work on one line, as many as fit whole, and the number of the others
 * at its end. The tags that do not fit wrap to a second line, which is cut off.
 */
const TagLine = ({ tags, theme }) => {
  const textScale = useTextScale();
  const height = LINE * textScale + 2 * PADDING;
  const [tops, setTops] = useState({});
  const place = useCallback(
    (index, top) => setTops(known => (known[index] === top ? known : { ...known, [index]: top })),
    [],
  );
  const tried = tags.slice(0, TRIED);
  const shown = tried.filter((_, i) => (tops[i] ?? 0) < height / 2).length;
  const chip = [styles.tag, { backgroundColor: theme.tagBackground, color: theme.tagTextColor }];
  return (
    <View style={styles.line}>
      <View style={[styles.tags, { height }]}>
        {tried.map((tag, i) => (
          <Text key={i} numberOfLines={1} style={chip} onLayout={e => place(i, e.nativeEvent.layout.y)}>
            {tag}
          </Text>
        ))}
      </View>
      {tags.length > shown ? (
        <Text numberOfLines={1} style={[...chip, { color: theme.secondaryTextColor }]}>
          {`+${tags.length - shown}`}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, flex: 1 },
  tags: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 6, overflow: 'hidden' },
  tag: {
    fontSize: 12,
    lineHeight: LINE,
    paddingHorizontal: 10,
    paddingVertical: PADDING,
    borderRadius: radius.pill,
    overflow: 'hidden',
    maxWidth: '100%',
  },
});

export default TagLine;
