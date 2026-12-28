import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import Step1 from './Screens/Step1Screen';
import Step2 from './Screens/Step2Screen';
import Step3 from './Screens/Step3Screen';
import Step4 from './Screens/Step4Screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import { radius } from '../utils/tokens';
import { forLog } from '../web/hideFromLog';

export default function MainOnboardScreen({
  setCurrentTheme,
  currentTheme,
  theme,
  setTheme,
  onFinish,
}) {
  const [screen, setScreen] = useState(0);
  const { t } = useTranslation();

  // The y/n word replacer. Saved at the end: its text is in the language chosen in step 2.
  const saveDefaultRule = async () => {
    if (await AsyncStorage.getItem('WordReplaceRules')) return;
    const title = t('onboard_yn_rule_title');
    const path = [t('navigation_more'), t('screen_more_nav_word-replacer'), title].join(' > ');
    await AsyncStorage.setItem(
      'WordReplaceRules',
      JSON.stringify([
        {
          title,
          match: 'y/n',
          replace: t('onboard_yn_rule_text', { path }),
          caseSensitive: false,
          useRegex: false,
        },
      ]),
    );
  };

  const finish = () => {
    saveDefaultRule().catch(error => console.error('Could not save the default rule:', forLog(error)));
    onFinish();
  };

  const renderScreen = () => {
    switch (screen) {
      case 0:
        return <Step1 currentTheme={currentTheme} setScreen={setScreen} />;
      case 1:
        return <Step2 currentTheme={currentTheme} setScreen={setScreen} />;
      case 2:
        return (
          <Step3
            currentTheme={currentTheme}
            setScreen={setScreen}
            theme={theme}
            setTheme={setTheme}
          />
        );
      case 3:
        return (
          <Step4
            currentTheme={currentTheme}
            setScreen={setScreen}
            onFinish={finish}
          />
        );
      default:
        return null;
    }
  };

  return (
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      {/* Progress dots – now 4 steps */}
      <View
        style={styles.dotsRow}
        accessible
        accessibilityLabel={t('onboard_progress', { step: screen + 1, total: 4 })}
      >
        {[0, 1, 2, 3].map(i => (
          <View
            key={i}
            style={[
              styles.dot,
              {
                backgroundColor:
                  i === screen
                    ? currentTheme.accentFill
                    : currentTheme.borderColor,
                width: i === screen ? 20 : 8,
              },
            ]}
          />
        ))}
      </View>

      {renderScreen()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 16,
  },
  dot: {
    height: 8,
    borderRadius: radius.pill,
  },
});
