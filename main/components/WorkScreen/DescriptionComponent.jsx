import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import HtmlTextRenderer from '../common/HtmlTextRenderer';
import { LinearGradient } from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { hiddenFromScreenReader } from '../../utils/accessibility';

const COLLAPSED_HEIGHT = 110;

// `translation`: the summary's translation, shown in its place with a switch back to
// the original; null when there is none. `whole`: all of it at once, without the button
// that opens it. `contentWidth`: how wide it is, where that is not the page's column.
export const WorkDescription = React.memo(({ work, currentTheme, jsonSettings, translation = null, whole = false, contentWidth }) => {
  const { t } = useTranslation();
  const [showOriginal, setShowOriginal] = useState(false);
  const hasTranslation = !!translation;
  useEffect(() => setShowOriginal(false), [hasTranslation]);
  const translated = translation && !showOriginal ? translation : null;
  const HTML_TAG_STYLES = {
    p: {
      fontSize: 14,
      paddingBottom: 12,
    },
    span: {
      fontSize: 14,
      paddingBottom: 12,
    },
    a: {
      fontSize: 14,
      paddingBottom: 12,
      color: currentTheme.primaryColor,
      textDecorationLine: 'underline'
    },
  };

  const [isExpanded, setIsExpanded] = useState(false);
  const [fullHeight, setFullHeight] = useState(0);

  const animatedHeight = useSharedValue(COLLAPSED_HEIGHT);

  const toggleDescription = useCallback(() => {
    const targetState = !isExpanded;
    const targetHeight = targetState ? (fullHeight || COLLAPSED_HEIGHT) : COLLAPSED_HEIGHT;

    animatedHeight.value = withTiming(targetHeight, { duration: 200 }, (finished) => {
      if (finished) {
        runOnJS(setIsExpanded)(targetState);
      }
    });

    setIsExpanded(targetState);
  }, [isExpanded, fullHeight, animatedHeight]);

  const animatedStyle = useAnimatedStyle(() => ({
    // A summary shorter than the closed height takes only its own.
    height: fullHeight > 0 ? Math.min(animatedHeight.value, fullHeight) : animatedHeight.value,
    overflow: 'hidden',
  }));

  const gradientStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      animatedHeight.value,
      // Gone when open, also when that adds only a line.
      [COLLAPSED_HEIGHT, Math.max(COLLAPSED_HEIGHT + 1, Math.min(COLLAPSED_HEIGHT + 30, fullHeight))],
      [1, 0],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      zIndex: opacity === 0 ? -1 : 2
    };
  });

  const renderedContent = useMemo(() => {
    return (
      <View style={styles.contentPadding}>
        {translated ? (
          <Text style={[styles.description, { color: currentTheme.textColor }]}>{translated}</Text>
        ) : jsonSettings?.preferHtml ? (
          <HtmlTextRenderer
            currentTheme={currentTheme}
            html={work?.descriptionHTML}
            extraTagsStyles={HTML_TAG_STYLES}
            contentWidth={contentWidth}
          />
        ) : (
          <Text style={[styles.description, { color: currentTheme.textColor }]}>
            {work?.description}
          </Text>
        )}
      </View>
    );
  }, [work?.descriptionHTML, work?.description, currentTheme, jsonSettings?.preferHtml, translated, contentWidth]);

  if (!work?.description) return null;

  const isActuallyTall = fullHeight > COLLAPSED_HEIGHT;
  const originalSwitch = translation ? (
    <TouchableOpacity
      onPress={() => setShowOriginal(v => !v)}
      accessibilityRole="button"
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Text style={[styles.toggle, { color: currentTheme.primaryColor }]}>
        {t(showOriginal ? 'translation_results_show_translation' : 'translation_results_show_original')}
      </Text>
    </TouchableOpacity>
  ) : null;

  if (whole) {
    return (
      <View style={styles.descriptionContainer}>
        {renderedContent}
        {originalSwitch}
      </View>
    );
  }

  return (
    <View style={styles.descriptionContainer}>
      <View
        style={styles.hiddenMeasurer}
        pointerEvents="none"
        {...hiddenFromScreenReader(true)}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && Math.abs(h - fullHeight) > 1) {
            setFullHeight(h);
            if (isExpanded) animatedHeight.value = h;
          }
        }}
      >
        {renderedContent}
      </View>

      <Animated.View style={[styles.descriptionWrapper, animatedStyle]}>
        {/* Not held to the box's height: iOS cuts the last line that fits off, instead of wrapping it. */}
        <View style={styles.ownHeight}>{renderedContent}</View>

        {isActuallyTall && (
          <Animated.View
            style={[styles.descriptionGradient, gradientStyle]}
            pointerEvents="none"
          >
            <LinearGradient
              colors={[`${currentTheme.backgroundColor}00`, currentTheme.backgroundColor]}
              style={{ flex: 1 }}
            />
          </Animated.View>
        )}
      </Animated.View>

      {isActuallyTall && (
        <TouchableOpacity
          style={styles.expandButton}
          onPress={toggleDescription}
          hitSlop={{ top: 16, bottom: 4 }}
          accessibilityRole="button"
          accessibilityLabel={t(isExpanded ? 'screen_work_summary_less' : 'screen_work_summary_more')}
        >
          <Icon
            name={isExpanded ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
            size={24}
            color={currentTheme.primaryColor}
          />
        </TouchableOpacity>
      )}

      {originalSwitch}
    </View>
  );
});

const styles = StyleSheet.create({
  descriptionContainer: {
    position: 'relative',
  },
  hiddenMeasurer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
    zIndex: -10,
  },
  descriptionWrapper: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  ownHeight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  contentPadding: {
    paddingBottom: 10,
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
  },
  toggle: { fontSize: 13, marginTop: 4 },
  descriptionGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 60,
    zIndex: 2,
  },
  expandButton: {
    alignSelf: 'center',
    paddingVertical: 0,
    width: '100%',
    alignItems: 'center',
    zIndex: 10,
  },
});