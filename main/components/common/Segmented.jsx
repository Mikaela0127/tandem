// The segmented control for two to five sibling choices: a grey track and one selection
// that slides between the options. The slide is skipped when the system asks for less
// motion (reanimated's default). An option with an `icon` shows that; its label is read out.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { controlShadow, radius } from '../../utils/tokens';

const PADDING = 4;

export default function Segmented({ theme, options, value, onChange, style }) {
  const [width, setWidth] = useState(0);
  const cell = width > 0 ? (width - 2 * PADDING) / options.length : 0;
  const index = options.findIndex(option => option.value === value);
  const x = useSharedValue(0);
  const [placed, setPlaced] = useState(false);

  useEffect(() => {
    if (cell === 0 || index < 0) return;
    // The first position is where it starts, not a move.
    x.value = placed ? withTiming(index * cell, { duration: 180 }) : index * cell;
    if (!placed) setPlaced(true);
  }, [cell, index, placed, x]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      style={[styles.track, { backgroundColor: theme.inputBackground }, style]}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      accessibilityRole="radiogroup"
    >
      {placed && index >= 0 ? (
        <Animated.View style={[styles.selection, { width: cell, backgroundColor: theme.controlSelected }, slide]} />
      ) : null}
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            style={styles.option}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={option.icon ? option.label : undefined}
          >
            {option.icon ? (
              <Icon name={option.icon} size={19} color={selected ? theme.textColor : theme.secondaryTextColor} />
            ) : (
              <Text
                style={[styles.label, { color: selected ? theme.textColor : theme.secondaryTextColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {option.label}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', padding: PADDING, borderRadius: radius.control },
  selection: {
    position: 'absolute',
    top: PADDING,
    bottom: PADDING,
    left: PADDING,
    borderRadius: radius.controlInner,
    ...controlShadow,
  },
  option: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  label: { fontSize: 14, fontWeight: '600' },
});
