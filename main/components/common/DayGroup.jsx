import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useCardRef } from '../../utils/keptPlace';
import { CARD_GAP, useDayColumns } from '../../utils/wideLayout';

/**
 * One day and its cards, the newest first: under the day in a single list, or on a wide
 * tablet beside it in rows. The cards stay mounted when that changes.
 */
export default function DayGroup({ title, theme, style, titleStyle, children }) {
  const { rail, cardWidth } = useDayColumns();
  const cardRef = useCardRef();
  return (
    <View style={[style, rail > 0 && styles.beside]}>
      <Text
        style={[titleStyle, { color: theme.textColor }, cardWidth && styles.aligned, rail > 0 && { width: rail }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
      <View style={cardWidth && styles.rows}>
        {React.Children.map(children, child => (
          <View ref={cardRef(child.key)} style={cardWidth && { width: cardWidth }}>
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  beside: { flexDirection: 'row', alignItems: 'flex-start' },
  // The page has the side margins then.
  aligned: { marginHorizontal: 0, paddingHorizontal: 0, paddingRight: CARD_GAP },
  rows: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: CARD_GAP },
});
