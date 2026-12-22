import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Slider from '@react-native-community/slider';

// A slider with a name and a value for the screen reader. On iOS the library drops
// onAccessibilityAction, so VoiceOver's swipe up or down is lost: a view around the slider
// takes it. TalkBack works on the native slider itself. `onStep` gets 1 or -1.
const AccessibleSlider = ({ accessibilityLabel, valueText, onStep, style, ...slider }) => {
  if (Platform.OS !== 'ios') {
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
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === 'increment') onStep(1);
        if (nativeEvent.actionName === 'decrement') onStep(-1);
      }}
    >
      <Slider {...slider} style={height === undefined ? undefined : { height }} />
    </View>
  );
};

export default AccessibleSlider;
