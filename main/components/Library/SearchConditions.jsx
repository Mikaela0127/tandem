import React, { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { hairline, radius } from '../../utils/tokens';

const LINES = 2;
const GAP = 8;
// Room that stays free: "+9" is a little wider than the "+7" that was measured, and the layout
// goes to another line for the smallest excess.
const SPARE = 2;
// A finger needs more height than a pill has: up to the next line of them.
const REACH = { top: GAP, bottom: GAP };

/**
 * How many pills of these widths stand in `room` on two lines. Where that is not all of them,
 * the one that counts the others stands there too, after them.
 */
export function pillsThatFit(widths, counter, room) {
  const lines = row => {
    let count = 1;
    let end = 0;
    for (const width of row) {
      const next = end ? end + GAP + width : width;
      if (end && next > room - SPARE) {
        count += 1;
        end = width;
      } else {
        end = next;
      }
    }
    return count;
  };
  let fit = widths.length;
  while (fit > 0 && lines(fit === widths.length ? widths : [...widths.slice(0, fit), counter]) > LINES) fit -= 1;
  return fit;
}

const widthOf = view => {
  let found = 0;
  view?.measure((_x, _y, width) => {
    found = width;
  });
  return found;
};

/**
 * The conditions of the search on show (see searchConditions) as pills on at most two lines; a
 * tap takes one away. `onMore` opens the filter form, which has those that do not fit; none
 * where it stands beside the works.
 * `sides`: the margins of the page under it.
 */
export default function SearchConditions({ conditions, onRemove, onMore, sides, theme }) {
  const { t } = useTranslation();
  const row = useRef(null);
  const pills = useRef([]);
  const counter = useRef(null);
  const texts = conditions.map(({ text, excluded }) =>
    excluded ? t('screen_browse_condition_excluded', { value: text }) : text,
  );

  // Drawn with all of them first and measured then, before anything of it is on the screen.
  const drawn = texts.join('\n');
  const [fit, setFit] = useState({});
  const measuring = fit.drawn !== drawn;
  const count = measuring ? conditions.length : fit.count;
  useLayoutEffect(() => {
    if (!measuring) return;
    const room = widthOf(row.current);
    const widths = pills.current.slice(0, conditions.length).map(widthOf);
    setFit({ drawn, room, count: pillsThatFit(widths, widthOf(counter.current), room) });
  }, [measuring, drawn, conditions.length]);

  const more = measuring ? conditions.length : conditions.length - count;
  return (
    <View style={[styles.strip, { borderBottomColor: theme.borderColor }]}>
      <View style={[styles.margins, sides]}>
        <View
          ref={row}
          style={styles.row}
          onLayout={({ nativeEvent }) => {
            // The window was turned or resized.
            if (Math.abs(nativeEvent.layout.width - fit.room) > 0.5) setFit({});
          }}
        >
          {conditions.slice(0, count).map(({ key, excluded }, i) => (
            <TouchableOpacity
              key={key}
              ref={view => {
                pills.current[i] = view;
              }}
              style={[styles.pill, { backgroundColor: excluded ? theme.warningBackground : theme.tagBackground }]}
              hitSlop={REACH}
              onPress={() => onRemove(conditions[i])}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('screen_browse_condition_remove', { text: texts[i] })}
            >
              <Text
                numberOfLines={1}
                style={[styles.text, { color: excluded ? theme.warningTextColor : theme.tagTextColor }]}
              >
                {texts[i]}
              </Text>
              <Icon name="close" size={16} color={excluded ? theme.warningTextColor : theme.secondaryTextColor} />
            </TouchableOpacity>
          ))}
          {more > 0 && (
            <TouchableOpacity
              ref={counter}
              style={[styles.pill, styles.counter, { backgroundColor: theme.tagBackground }]}
              hitSlop={REACH}
              onPress={onMore}
              disabled={!onMore}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t('screen_browse_conditions_more', { count: more })}
            >
              <Text style={[styles.text, styles.counterText, { color: theme.primaryColor }]}>{`+${more}`}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { borderBottomWidth: hairline },
  margins: { paddingHorizontal: 16, paddingVertical: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: GAP },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '45%',
    borderRadius: radius.pill,
    paddingVertical: 7,
    paddingLeft: 13,
    paddingRight: 9,
  },
  text: { fontSize: 14, lineHeight: 18, flexShrink: 1 },
  counter: { paddingRight: 13 },
  counterText: { fontWeight: '600' },
});
