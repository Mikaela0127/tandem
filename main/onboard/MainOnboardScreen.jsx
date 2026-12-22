import { SafeAreaView, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import Step1 from './Screens/Step1Screen';
import Step2 from './Screens/Step2Screen';
import Step3 from './Screens/Step3Screen';
import Step4 from './Screens/Step4Screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import { radius } from '../utils/tokens';

export default function MainOnboardScreen({
  setCurrentTheme,
  currentTheme,
  theme,
  setTheme,
  onFinish,
}) {
  const [screen, setScreen] = useState(0);
  const { t } = useTranslation();

  useEffect(() => {
    //Thingy that only runs once

    //Setup the y/n word replacer
    AsyncStorage.getItem('WordReplaceRules').then(value => {
      if (!value) {
        AsyncStorage.setItem(
          'WordReplaceRules',
          JSON.stringify([
            {
              title: 'Y/N Replacer',
              match: 'y/n',
              replace: '[Go to (More > Word Replacer > Y/N Replacer) to set your name]',
              caseSensitive: false,
              useRegex: false,
            },
          ]),
        );
      }
    });
  }, [])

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
            onFinish={onFinish}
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
