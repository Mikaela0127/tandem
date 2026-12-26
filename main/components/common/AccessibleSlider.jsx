import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { hiddenFromScreenReader } from '../../utils/accessibility';

const STEPS = [{ name: 'increment' }, { name: 'decrement' }];

// A slider with a name and a value for the screen reader. On iOS the library drops
// onAccessibilityAction, so VoiceOver's swipe up or down is lost: a view around the slider
// takes it. TalkBack works on the native slider itself, which it reads as a percentage of the
// whole way; with `saysValue` it too gets the view, and reads `valueText`. `onStep` gets 1 or -1.
const AccessibleSlider = ({ accessibilityLabel, valueText, onStep, saysValue = false, style, ...slider }) => {
  if (Platform.OS !== 'ios' && !saysValue) {
    return <Slider {...slider} style={style} accessibilityLabel={accessibilityLabel} />;
  }
  const { height } = StyleSheet.flatten(style) ?? {};
  return (
    <View
      style={style}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: valueText }}
      accessibilityActions={Platform.OS === 'ios' ? undefined : STEPS}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'increment') onStep(1);
        if (nativeEvent.actionName === 'decrement') onStep(-1);
      }}
    >
      <Slider
        {...slider}
        style={height === undefined ? undefined : { height }}
        {...(Platform.OS !== 'ios' && hiddenFromScreenReader(true))}
      />
    </View>
  );
};

export default AccessibleSlider;
