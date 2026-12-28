// What can be set while reading: brightness and the paper behind the text, and its font and layout.
// On a phone each of the two stands in a low sheet in place of the bars, with the text above it
// changing at once; on a tablet both stand in the panel at the right.
import React, { Fragment, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { takeFont } from '../../reader/fontFile';
import { papers, paperSetting } from '../../reader/papers';
import {
  FACES,
  getReaderSettings,
  MARGINS,
  PAPERS,
  patchReaderSettings,
  RANGES,
  TEXT_DEFAULTS,
  textSize,
  useReaderSettings,
} from '../../reader/readerSettings';
import { hiddenFromScreenReader, useScreenReaderFocus } from '../../utils/accessibility';
import {
  HAS_BRIGHTNESS,
  lookAtBrightness,
  moveBrightness,
  setBrightness,
  useBrightness,
} from '../../utils/readingScreen';
import { useJustChanged } from '../../utils/justChanged';
import { hairline, mono, radius } from '../../utils/tokens';
import { themes } from '../../utils/themes';
import { useTextScale } from '../../utils/windowSize';
import AccessibleSlider from '../common/AccessibleSlider';
import Segmented from '../common/Segmented';
import { PanelHeader } from './ReaderPanel';

const CIRCLE = 34;
// Room for the names, so that the controls beside them stand in one line.
const LABEL = 56;
// The circles and buttons are smaller than a finger.
const CIRCLE_HIT_SLOP = { top: 7, bottom: 7, left: 4, right: 4 };
const BUTTON_HIT_SLOP = { top: 6, bottom: 6, left: 3, right: 3 };
const PILL_HIT_SLOP = { top: 9, bottom: 9 };
// Numbers with a place of their own width.
const MAX_FONT_SCALE = 1.4;
// From here on a name stands over its control instead of beside it.
const STACKED = 1.6;
// In a window lower than this, all rows of font and layout would leave less of the text in sight than five of them
// do on a small phone (360 x 640).
const ROOM_FOR_ALL = 736;

// Half of a circle for each kind of theme.
const BothThemes = () => (
  <Svg width={CIRCLE} height={CIRCLE} viewBox="0 0 34 34" style={styles.halves}>
    <Circle cx={17} cy={17} r={17} fill={themes.light.backgroundColor} />
    <Path d="M29.02 4.98 A17 17 0 0 1 4.98 29.02 Z" fill={themes.dark.backgroundColor} />
  </Svg>
);

const PaperCircle = ({ name, selected, theme, onPress }) => {
  const { t } = useTranslation();
  const paper = papers[name];
  return (
    <Pressable
      style={[styles.circle, { backgroundColor: paper?.backgroundColor }]}
      hitSlop={CIRCLE_HIT_SLOP}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={t(`reader_paper_${name}`)}
      accessibilityState={{ checked: selected }}
    >
      {paper ? (
        <Text style={[styles.sample, { color: paper.textColor }]} allowFontScaling={false}>
          {t('reader_paper_sample')}
        </Text>
      ) : (
        <BothThemes />
      )}
      {selected ? <View style={[styles.ring, { borderColor: theme.accentFill }]} pointerEvents="none" /> : null}
    </Pressable>
  );
};

// The brightness of the screen while reading: the system's until the slider is moved.
const Brightness = ({ theme }) => {
  const { t } = useTranslation();
  const { own, system } = useBrightness();
  const value = own ?? system;
  const same = own === null;
  useEffect(() => {
    lookAtBrightness();
  }, []);
  return (
    <View style={styles.brightness}>
      <View style={styles.brightnessSlider}>
        <Icon name="brightness-low" size={22} color={theme.iconColor} />
        <AccessibleSlider
          style={styles.slider}
          minimumValue={0}
          maximumValue={1}
          value={value}
          onValueChange={setBrightness}
          minimumTrackTintColor={theme.accentFill}
          maximumTrackTintColor={theme.borderColor}
          thumbTintColor={theme.accentFill}
          accessibilityLabel={t('reader_brightness')}
          valueText={`${Math.round(value * 100)}%`}
          saysValue
          onStep={by => moveBrightness(by * 0.05)}
        />
        <Icon name="brightness-high" size={22} color={theme.iconColor} />
      </View>
      <TouchableOpacity
        style={[styles.pill, { backgroundColor: same ? theme.accentFill : theme.inputBackground }]}
        hitSlop={PILL_HIT_SLOP}
        onPress={() => setBrightness(null)}
        accessibilityRole="button"
        accessibilityState={{ selected: same }}
      >
        <Text style={[styles.pillText, { color: same ? theme.onAccent : theme.textColor }, same && styles.pillOn]}>
          {t('reader_brightness_system')}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const lightTitle = t => (HAS_BRIGHTNESS ? t('reader_light_title') : t('reader_background'));

/** Brightness and papers. `appTheme` is the theme of the app: its light one has a paper of its own. */
export function LightSettings({ theme, appTheme }) {
  const { t } = useTranslation();
  const textScale = useTextScale();
  const setting = paperSetting(appTheme);
  const chosen = useReaderSettings()[setting];
  return (
    <View>
      {HAS_BRIGHTNESS ? <Brightness theme={theme} /> : null}
      <View style={styles.paperName}>
        {/* Without the brightness this is what the title says. */}
        {HAS_BRIGHTNESS ? (
          <Text
            style={[styles.text, { minWidth: Math.round(LABEL * textScale), color: theme.secondaryTextColor }]}
          >
            {t('reader_background')}
          </Text>
        ) : null}
        <Text style={[styles.text, { color: theme.textColor }]}>{t(`reader_paper_${chosen}`)}</Text>
      </View>
      <View style={styles.circles} accessibilityRole="radiogroup" accessibilityLabel={t('reader_background')}>
        {PAPERS.map(name => (
          <PaperCircle
            key={name}
            name={name}
            selected={name === chosen}
            theme={theme}
            onPress={() => patchReaderSettings({ [setting]: name })}
          />
        ))}
      </View>
    </View>
  );
}

// A name with its control beside it, which takes the rest of the row or, `atEnd`, stands at its end.
const Row = ({ label, atEnd = false, onLayout, theme, children }) => {
  const textScale = useTextScale();
  const stacked = !atEnd && textScale >= STACKED;
  return (
    <View style={[styles.row, stacked && styles.stacked]} onLayout={onLayout}>
      <Text
        style={[
          styles.text,
          { color: theme.secondaryTextColor },
          atEnd ? styles.fill : !stacked && { minWidth: Math.round(LABEL * textScale) },
        ]}
      >
        {label}
      </Text>
      <View style={[styles.control, !atEnd && !stacked && styles.fill]}>{children}</View>
    </View>
  );
};

const Stepper = ({ name, label, value, asPercent = false, onLayout, theme }) => {
  const { t } = useTranslation();
  const { min, max, step } = RANGES[name];
  const written = number => (asPercent ? `${number}%` : number.toFixed(1));
  const button = (icon, by, spoken) => {
    const enabled = by < 0 ? value > min : value < max;
    return (
      <TouchableOpacity
        style={[styles.stepperButton, { backgroundColor: theme.inputBackground }, !enabled && styles.off]}
        hitSlop={BUTTON_HIT_SLOP}
        onPress={() => {
          // Not from `value`: the second of two quick taps comes before the first is drawn.
          patchReaderSettings({ [name]: getReaderSettings()[name] + by });
          AccessibilityInfo.announceForAccessibility(written(getReaderSettings()[name]));
        }}
        disabled={!enabled}
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityState={{ disabled: !enabled }}
      >
        <Icon name={icon} size={20} color={theme.textColor} />
      </TouchableOpacity>
    );
  };
  return (
    <Row label={label} onLayout={onLayout} theme={theme} atEnd>
      {button('remove', -step, t('reader_text_less', { what: label }))}
      <Text
        style={[styles.stepperValue, { color: theme.textColor }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        numberOfLines={1}
      >
        {written(value)}
      </Text>
      {button('add', step, t('reader_text_more', { what: label }))}
    </Row>
  );
};

/**
 * Font and layout. `chinese` says which Chinese fonts the page has found, null before it has looked. `onFold` gets
 * the height at which to cut them where there is no room for all: in the middle of a row, which shows that there are
 * more.
 */
export function TextSettings({ theme, chinese, onFold }) {
  const { t } = useTranslation();
  const settings = useReaderSettings();
  const size = textSize(settings);
  const percent = `${Math.round(size * 100)}%`;
  const setSize = value => patchReaderSettings({ size: value, customSize: true });
  // A Kai that is not there is drawn as a serif.
  const face = settings.face === 'kai' && !chinese?.kai ? 'serif' : settings.face;
  const setFace = value => {
    if (value === 'file') takeFont(t);
    else patchReaderSettings({ face: value });
  };
  return (
    <View style={styles.rows}>
      <Row label={t('reader_text_size')} theme={theme}>
        <Text style={[styles.smallA, { color: theme.textColor }]} allowFontScaling={false} {...hiddenFromScreenReader(true)}>
          A
        </Text>
        <AccessibleSlider
          style={styles.slider}
          minimumValue={RANGES.size.min}
          maximumValue={RANGES.size.max}
          step={RANGES.size.step}
          value={size}
          onValueChange={setSize}
          minimumTrackTintColor={theme.accentFill}
          maximumTrackTintColor={theme.borderColor}
          thumbTintColor={theme.accentFill}
          accessibilityLabel={t('screen_preferences_label_font_size')}
          valueText={percent}
          saysValue
          onStep={by => setSize(textSize(getReaderSettings()) + by * RANGES.size.step)}
        />
        <Text style={[styles.largeA, { color: theme.textColor }]} allowFontScaling={false} {...hiddenFromScreenReader(true)}>
          A
        </Text>
        <Text
          style={[styles.percent, { color: theme.textColor }]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          numberOfLines={1}
          {...hiddenFromScreenReader(true)}
        >
          {percent}
        </Text>
      </Row>
      <Row label={t('screen_preferences_label_font')} theme={theme}>
        <View style={styles.fill}>
          <Segmented
            theme={theme}
            options={FACES.filter(value => value !== 'kai' || chinese?.kai).map(value => ({
              value,
              label: t(`reader_font_${value}`),
            }))}
            value={face}
            onChange={setFace}
          />
          {face === 'serif' && chinese && !chinese.serif ? (
            <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{t('reader_font_latin_only')}</Text>
          ) : null}
        </View>
      </Row>
      <Stepper name="line" label={t('reader_text_line')} value={settings.line} theme={theme} />
      <Stepper name="para" label={t('reader_text_para')} value={settings.para} theme={theme} />
      <Stepper
        name="indent"
        label={t('reader_text_indent')}
        value={settings.indent}
        onLayout={onFold && (({ nativeEvent: { layout } }) => onFold(Math.round(layout.y + layout.height / 2)))}
        theme={theme}
      />
      <Stepper name="letters" label={t('reader_text_letters')} value={settings.letters} asPercent theme={theme} />
      <Row label={t('reader_text_margins')} theme={theme}>
        <Segmented
          theme={theme}
          style={styles.fill}
          options={MARGINS.map(value => ({ value, label: t(`reader_margin_${value}`) }))}
          value={settings.margin}
          onChange={margin => patchReaderSettings({ margin })}
        />
      </Row>
      {/* Keeps the last one as wide as the others where there are two columns. */}
      <View style={styles.filler} />
    </View>
  );
}

/** Puts font and layout back to what they were; off while they are that. */
const Reset = ({ theme }) => {
  const { t } = useTranslation();
  const settings = useReaderSettings();
  const size = textSize(settings);
  const changed =
    size !== TEXT_DEFAULTS.size ||
    ['face', 'line', 'para', 'indent', 'letters', 'margin'].some(name => settings[name] !== TEXT_DEFAULTS[name]);
  return (
    <TouchableOpacity
      style={[styles.reset, !changed && styles.off]}
      onPress={() => patchReaderSettings(TEXT_DEFAULTS)}
      disabled={!changed}
      accessibilityRole="button"
      accessibilityState={{ disabled: !changed }}
    >
      <Text style={[styles.resetText, { color: theme.primaryColor }]}>{t('reader_text_reset')}</Text>
    </TouchableOpacity>
  );
};

/**
 * On a phone: one of the two, `tool` being 'light' or 'text', at the bottom of the reader. `onHeight`
 * gets the height it takes there.
 */
export function ReaderSheet({ tool, theme, appTheme, chinese, onClose, onHeight }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const textScale = useTextScale();
  const stacked = textScale >= STACKED;
  // Four and a half rows, until they are measured.
  const [fold, setFold] = useState(216);
  const cut = tool === 'text' && (stacked || height < ROOM_FOR_ALL);
  const title = useRef(null);
  useScreenReaderFocus(title);
  const justOpened = useJustChanged();
  return (
    // Not faded in like the sheet itself: iOS gives a touch to what lies under a view that is still
    // transparent, and the second of two quick taps would get to the text and close the sheet.
    <View style={styles.sheetPlace} onStartShouldSetResponderCapture={justOpened}>
      <Animated.View
        entering={FadeInDown.duration(200)}
        exiting={FadeOutDown.duration(150)}
        style={[
          styles.sheet,
          {
            maxHeight: Math.round(height * 0.7),
            paddingBottom: Math.max(16, insets.bottom + 4),
            backgroundColor: theme.cardBackground,
            borderColor: theme.borderColor,
          },
        ]}
        onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
        onAccessibilityEscape={onClose}
      >
        <Fragment key={textScale}>
          <View style={[styles.header, styles.sheetPart, stacked && styles.headerStacked]}>
            <View style={[styles.heading, stacked && styles.headingStacked]}>
              <Text
                ref={title}
                style={[styles.title, stacked && styles.titleStacked, { color: theme.textColor }]}
                accessibilityRole="header"
              >
                {tool === 'light' ? lightTitle(t) : t('reader_text_title')}
              </Text>
              {tool === 'text' ? <Reset theme={theme} /> : null}
            </View>
            <TouchableOpacity
              style={styles.close}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('general_close')}
            >
              <Icon name="close" size={22} color={theme.iconColor} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={[styles.content, cut && { maxHeight: fold }]}
            contentContainerStyle={styles.sheetPart}
            bounces={false}
          >
            {tool === 'light' ? (
              <LightSettings theme={theme} appTheme={appTheme} />
            ) : (
              <TextSettings theme={theme} chinese={chinese} onFold={setFold} />
            )}
          </ScrollView>
        </Fragment>
      </Animated.View>
    </View>
  );
}

/** On a tablet: both, in the panel at the right. */
export function ReaderDisplay({ theme, appTheme, chinese, onClose }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const heading = (words, action) => (
    <View style={styles.header}>
      <Text style={[styles.title, { color: theme.textColor }]} accessibilityRole="header">
        {words}
      </Text>
      {action}
    </View>
  );
  return (
    <>
      <PanelHeader title={t('reader_display')} onClose={onClose} theme={theme} />
      <ScrollView contentContainerStyle={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        <View key={useTextScale()}>
          {heading(lightTitle(t))}
          <LightSettings theme={theme} appTheme={appTheme} />
          <View style={[styles.rule, { backgroundColor: theme.borderColor }]} />
          {heading(t('reader_text_title'), <Reset theme={theme} />)}
          <TextSettings theme={theme} chinese={chinese} />
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  text: { fontSize: 14 },
  off: { opacity: 0.3 },
  // One pixel past the edges: only the line at the top shows, and Android draws the last row of
  // pixels of a view with round corners half transparent.
  sheetPlace: { position: 'absolute', left: -1, right: -1, bottom: -1 },
  sheet: {
    paddingTop: 6,
    borderWidth: hairline,
    borderTopLeftRadius: radius.surface,
    borderTopRightRadius: radius.surface,
    boxShadow: '0 -4px 24px rgba(11, 16, 32, 0.18)',
  },
  sheetPart: { paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  headerStacked: { alignItems: 'flex-start' },
  heading: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  headingStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  title: { flex: 1, fontSize: 16, fontWeight: '600' },
  titleStacked: { flex: 0 },
  // Its icon ends where the text does.
  close: { width: 44, height: 44, marginRight: -11, alignItems: 'center', justifyContent: 'center' },
  reset: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 3 },
  resetText: { fontSize: 14, fontWeight: '600' },
  content: { flexGrow: 0, flexShrink: 1 },
  panel: { paddingHorizontal: 20, paddingTop: 8 },
  rule: { height: hairline, marginTop: 16, marginBottom: 8 },

  // Two rows where the text is very large.
  brightness: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, paddingVertical: 2 },
  brightnessSlider: { flexGrow: 1, flexBasis: 180, minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  pillText: { fontSize: 13 },
  pillOn: { fontWeight: '600' },
  // Lines of a row that wraps stand at its top, unless told otherwise.
  paperName: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    columnGap: 12,
    minHeight: 36,
  },
  // The ring around the chosen one needs the padding: what scrolls is cut at its edge.
  circles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
    width: '100%',
    maxWidth: 440,
    paddingVertical: 6,
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderWidth: 1,
    borderColor: 'rgba(120, 110, 90, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halves: { position: 'absolute', top: -1, left: -1 },
  ring: {
    position: 'absolute',
    top: -5,
    right: -5,
    bottom: -5,
    left: -5,
    borderWidth: 2,
    borderRadius: CIRCLE / 2 + 4,
  },
  sample: { fontSize: 13 },

  // Two columns where there is room for them, as on a phone held sideways.
  rows: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 32 },
  row: {
    flexGrow: 1,
    flexBasis: 280,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 2,
  },
  filler: { flexGrow: 1, flexBasis: 280 },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 4, paddingVertical: 6 },
  control: { flexDirection: 'row', alignItems: 'center' },
  smallA: { fontSize: 13 },
  largeA: { fontSize: 21 },
  slider: { flex: 1, height: 32, marginHorizontal: 8 },
  percent: { ...mono, minWidth: 46, fontSize: 13, textAlign: 'right' },
  note: { fontSize: 12, marginTop: 4, marginHorizontal: 4 },
  stepperButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { ...mono, minWidth: 50, marginHorizontal: 6, fontSize: 14, textAlign: 'center' },
});
