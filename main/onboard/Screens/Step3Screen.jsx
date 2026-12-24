import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { themes } from '../../utils/themes';
import { AUTOMATIC, choiceFor, themeOption } from '../../utils/themeChoice';
import { hairline, radius } from '../../utils/tokens';
import { buttonInRow, buttonRow, onboardColumn } from '../tabletLayout';

// The automatic card shows both of its themes, side by side.
const previews = key => (key === AUTOMATIC ? [themes.light, themes.dark] : [themes[key]]);

const THEMES = [
  {
    key: 'system',
    label: 'system',
    icon: 'brightness-auto',
  },
  {
    key: 'light',
    label: 'light',
    icon: 'wb-sunny',
  },
  {
    key: 'dark',
    label: 'dark',
    icon: 'brightness-3',
  },
  {
    key: 'black',
    label: 'black',
    icon: 'brightness-1',
  },
];

export default function Step3({ currentTheme, setScreen, theme, setTheme }) {
  const { t } = useTranslation();

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, onboardColumn]}
        showsVerticalScrollIndicator={false}
        bounces={true}
      >
        <Text
          style={[styles.heading, { color: currentTheme.textColor }]}
          accessibilityRole="header"
        >
          {t('onboard_step3_title')}
        </Text>
        <Text style={[styles.subheading, { color: currentTheme.secondaryTextColor }]}>
          {t('onboard_step3_sub')}
        </Text>

        <View style={styles.themeList}>
          {THEMES.map(themeItem => {
            const isActive = themeOption(theme) === themeItem.key;
            const colors = themes[themeItem.key] ?? currentTheme;
            return (
              <TouchableOpacity
                key={themeItem.key}
                style={[
                  styles.themeCard,
                  {
                    backgroundColor: colors.backgroundColor,
                    borderColor: isActive ? currentTheme.primaryColor : currentTheme.borderColor,
                    borderWidth: isActive ? 2 : hairline,
                  },
                ]}
                onPress={() => setTheme(choiceFor(themeItem.key, theme))}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ checked: isActive }}
              >
                <View style={styles.previews}>
                  {previews(themeItem.key).map(preview => (
                    <View
                      key={preview.name}
                      style={[styles.previewStrips, { backgroundColor: preview.backgroundColor }]}
                    >
                      {[preview.cardBackground, preview.inputBackground, preview.borderColor].map((color, i) => (
                        <View
                          key={i}
                          style={[styles.strip, { backgroundColor: color, opacity: 1 - i * 0.15 }]}
                        />
                      ))}
                    </View>
                  ))}
                </View>
                <View style={styles.themeCardBottom}>
                  <Icon name={themeItem.icon} size={18} color={colors.textColor} />
                  <Text style={[styles.themeLabel, { color: colors.textColor }]}>
                    {t('screen_preferences_label_theme_' + themeItem.label)}
                  </Text>
                  {isActive && (
                    <View style={[styles.activeBadge, { backgroundColor: currentTheme.accentFill }]}>
                      <Icon name="check" size={12} color={currentTheme.onAccent} />
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={[styles.infoBox, { backgroundColor: currentTheme.inputBackground, borderColor: currentTheme.borderColor }]}>
          <Icon name="tune" size={16} color={currentTheme.secondaryTextColor} />
          <Text style={[styles.infoText, { color: currentTheme.secondaryTextColor }]}>
            {t('onboard_step3_info_text')}
          </Text>
        </View>
      </ScrollView>

      <View style={[styles.navRow, buttonRow, { borderTopColor: currentTheme.borderColor }]}>
        <TouchableOpacity
          style={[styles.backButton, { borderColor: currentTheme.borderColor }]}
          onPress={() => setScreen(prev => prev - 1)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('general_back')}
        >
          <Icon name="arrow-back" size={20} color={currentTheme.textColor} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.nextButton, buttonInRow, { backgroundColor: currentTheme.accentFill }]}
          onPress={() => setScreen(prev => prev + 1)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={[styles.nextButtonText, { color: currentTheme.onAccent }]}>{t('onboard_step3_button')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 32,
    paddingTop: 48,
    paddingBottom: 24,
    flexGrow: 1,
  },
  heading: {
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  subheading: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 32,
  },
  themeList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
  },
  themeCard: {
    // Two in a row.
    flexBasis: '40%',
    flexGrow: 1,
    borderRadius: radius.surface,
    overflow: 'hidden',
    minHeight: 120,
    justifyContent: 'space-between',
  },
  previews: { flexGrow: 1, minHeight: 54, flexDirection: 'row' },
  previewStrips: {
    flex: 1,
    padding: 10,
    gap: 5,
  },
  strip: {
    height: 8,
    borderRadius: radius.pill,
  },
  themeCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 6,
  },
  themeLabel: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  activeBadge: {
    width: 18,
    height: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 14,
    borderRadius: radius.inset,
    borderWidth: hairline,
  },
  infoText: {
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
  },
  navRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 32,
    paddingTop: 16,
    paddingBottom: 32,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 52,
    height: 52,
    borderRadius: radius.controlInner,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextButton: {
    flex: 1,
    height: 52,
    borderRadius: radius.controlInner,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextButtonText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
