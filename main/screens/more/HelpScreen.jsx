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
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { projectLink } from '../../constant';
import { column } from '../../utils/tablet';
import { hairline } from '../../utils/tokens';

export default function HelpScreen({ route }) {
  const { setScreens, currentTheme } = route.params;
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
          {t('screen_help_title')}
        </Text>
      </View>
      <ScrollView contentContainerStyle={column}>
        <View style={styles.mainContent}>
          <Image style={styles.image} source={require('../../res/CO3.png')} />
          <View
            style={[
              styles.separator,
              { backgroundColor: currentTheme.borderColor },
            ]}
          />
          <Text style={[styles.appName, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('general_app_name')}
          </Text>
          <Text
            style={[
              { paddingTop: 20, margin: 16, color: currentTheme.textColor },
            ]}
          >
            {t('screen_help_sub')}
          </Text>
        </View>
        <View style={[{ margin: 16 }]}>
          {projectLink() ? (
            <LinkButton
              url={projectLink('/issues')}
              label={t('screen_help_github')}
              theme={currentTheme}
            />
          ) : null}
        </View>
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
          flexDirection: "row",
          alignItems: "center",
          paddingTop: 16,
        },
      ]}
      onPress={() => Linking.openURL(url)}
      accessibilityRole="link"
    >
      <Icon name={"link"} size={20} color={theme.textColor} />
      <Text style={[styles.buttonText, { color: theme.textColor}]}>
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
  }
});
