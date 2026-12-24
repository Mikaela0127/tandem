import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  co3Version,
  licenceUrl,
  projectLink,
  upstreamUrl,
} from '../../constant';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import { hiddenFromScreenReader } from '../../utils/accessibility';
import { column } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';

export default function AboutScreen({ route }) {
  const { setScreens, currentTheme, db } = route.params;
  const navigation = useNavigation();

  function onBack() {
    navigation.goBack();
  }

  const { t } = useTranslation();

  return (
    <SafeAreaView
      style={[
        { backgroundColor: currentTheme.backgroundColor },
        styles.container,
      ]}
    >
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('general_back')}
        >
          <Icon name="arrow-back" size={24} color={currentTheme.textColor} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('screen_about_title')}
        </Text>
      </View>
      <ScrollView style={{ height: '100%' }} contentContainerStyle={column}>
        <View style={styles.mainContent}>
          {/* The way to the debug screen is hidden from everybody. */}
          <TouchableOpacity
            onPress={() =>
              navigation.push('Debug', {
                setScreens: setScreens,
                db: db,
              })
            }
            accessible={false}
            {...hiddenFromScreenReader(true)}
          >
            <Image style={styles.image} source={require('../../res/CO3.png')} />
          </TouchableOpacity>
          <View
            style={[
              styles.separator,
              { backgroundColor: currentTheme.borderColor },
            ]}
          />
          <Text style={[styles.appName, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('general_app_name')}
          </Text>
          <Text style={[{ paddingTop: 20, color: currentTheme.textColor }]}>
            {t('screen_about_sub')}
          </Text>
        </View>
        <View style={[{ margin: 16 }]}>
          <Text style={[{ color: currentTheme.textColor }]}>
            {t('screen_about_text_1')}
          </Text>
          <Text style={[{ paddingTop: 5, color: currentTheme.textColor }]}>
            {t('screen_about_text_2')}
          </Text>
          <View
            style={[
              styles.card,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <Icon
              name="info-outline"
              size={20}
              color={currentTheme.secondaryTextColor}
            />
            <Text style={[styles.cardText, { color: currentTheme.textColor }]}>
              {t('general_unofficial_notice')}
            </Text>
          </View>
          <View
            style={[
              styles.card,
              styles.cardColumn,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
              },
            ]}
          >
            <Text style={[styles.cardTitle, { color: currentTheme.textColor }]} accessibilityRole="header">
              {t('screen_about_credit_title')}
            </Text>
            <Text
              style={[
                styles.cardText,
                styles.cardTextFlush,
                { color: currentTheme.secondaryTextColor },
              ]}
            >
              {t('screen_about_credit')}
            </Text>
            <LinkButton
              url={upstreamUrl}
              label={t('screen_about_credit_link')}
              theme={currentTheme}
            />
            <LinkButton
              url={licenceUrl}
              label={t('screen_about_licence_link')}
              theme={currentTheme}
            />
          </View>
          {projectLink() ? (
            <>
              <LinkButton
                url={projectLink('/releases')}
                label={t('screen_about_news')}
                theme={currentTheme}
              />
              <LinkButton
                url={projectLink()}
                label={t('screen_about_source')}
                theme={currentTheme}
              />
            </>
          ) : null}
        </View>
        <Text
          style={[
            {
              color: currentTheme.secondaryTextColor,
              width: '100%',
              textAlign: 'center',
            },
          ]}
        >
          {t('screen_about_version', { co3Version: co3Version })}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function LinkButton({ url, label, theme }) {
  return (
    <TouchableOpacity
      style={[
        {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          paddingTop: 16,
        },
      ]}
      onPress={() => {
        InAppBrowser.open(url, {
          // Android
          showTitle: true,
          toolbarColor: theme.backgroundColor,
          enableUrlBarHiding: true,
          enableDefaultShare: true,
          forceCloseOnRedirection: false,
          // iOS
          dismissButtonStyle: 'close',
          preferredBarTintColor: theme.backgroundColor,
          preferredControlTintColor: theme.textColor,
        });
      }}
      accessibilityRole="link"
    >
      <Icon name={'link'} size={20} color={theme.textColor} />
      <Text style={[styles.buttonText, { color: theme.textColor }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    height: '100%',
  },
  mainContent: {
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingBottom: 10,
    paddingTop: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
  },
  appName: {
    fontSize: 24,
    fontWeight: '600',
  },
  buttonText: {
    fontSize: 20,
    fontWeight: 'ultralight',
    textDecorationLine: 'underline',
    marginLeft: 16,
  },
  image: {
    width: 100,
    height: 100,
    margin: 35,
  },
  separator: {
    height: hairline,
    width: '100%',
    marginBottom: 20,
  },
  card: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    padding: 16,
    marginTop: 16,
    flexDirection: 'row',
    gap: 12,
  },
  cardColumn: {
    flexDirection: 'column',
    gap: 0,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  cardText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  cardTextFlush: {
    flex: 0,
    paddingTop: 6,
  },
});
