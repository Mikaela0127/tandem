import React, { useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../../components/common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import login, { endLoginWithoutToken, keepLogin, validateCookie } from '../../web/account/login';
import { logout, logoutDone } from '../../web/account/logout';
import {
  deleteCredsPasswd,
  getCredsToken,
  getUsername,
  hasSavedPassword,
  runAll,
  setCredsPasswd,
  setLastLogin,
  setUsernameOnly,
} from '../../storage/Credentials';
import CustomAlert from '../../components/CustomAlert';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppContext } from '../../app';
import {
  backdropColor,
  dialogShadow,
  hairline,
  radius,
} from '../../utils/tokens';
import { column, IS_MAC, IS_TABLET } from '../../utils/tablet';
import { useTextScale } from '../../utils/windowSize';
import BackButton from '../../components/common/BackButton';
import { forLog } from '../../web/hideFromLog';

const LoginScreen = ({ route }) => {
  const { currentTheme } = useContext(AppContext);
  const navigation = useNavigation();

  const textScale = useTextScale();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [validating, setValidating] = useState(true);
  const [alert, setAlert] = useState({
    visible: false,
    title: '',
    message: '',
  });
  const [sessionInfo, setSessionInfo] = useState({
    visible: false,
    username: '',
    hasSavedPassword: false,
  });

  const { t } = useTranslation();

  useEffect(() => {
    checkLoginStatus();
  }, []);

  const checkLoginStatus = async () => {
    setValidating(true);
    await logoutDone();
    let storedToken = null;
    let loggedIn;
    try {
      storedToken = await getCredsToken({ orThrow: IS_MAC });
      loggedIn = !!storedToken;
    } catch {
      // The reader keeps the Mac's keychain closed. The cookies may still hold a login, and only
      // this page can end it.
      loggedIn = true;
    }
    try {
      // Only AO3 saying so ends the login shown here, not a page that tells nothing.
      if (loggedIn) loggedIn = (await validateCookie(storedToken)) !== false;
      else await endLoginWithoutToken();
    } catch (error) {
      // No answer (offline, a pause AO3 asked for, a keychain that refuses): the login stored here still stands.
      console.error('Token validation error:', forLog(error));
    }
    setIsLoggedIn(loggedIn);
    setValidating(false);
  };

  const showAlert = (title, message) => {
    setAlert({ visible: true, title, message });
  };

  const hideAlert = () => {
    setAlert({ ...alert, visible: false });
  };

  // Shows the username and whether a password is saved. The password itself is
  // never read for this (reading it asks for biometrics) and never shown.
  const showSessionInfo = async () => {
    try {
      setSessionInfo({
        visible: true,
        username: await getUsername(),
        hasSavedPassword: await hasSavedPassword(),
      });
    } catch (error) {
      console.error('Error retrieving session info:', forLog(error));
      showAlert(t('general_error'), t('screen_account_session_failed'));
    }
  };

  const hideSessionInfo = () => {
    setSessionInfo({
      visible: false,
      username: '',
      hasSavedPassword: false,
    });
  };

  const handleLogin = async () => {
    if (!username || !password) {
      showAlert(t('general_error'), t('screen_account_enter_both'));
      return;
    }

    setIsLoading(true);
    try {
      const session = await login(username, password);

      if (session) {
        await keepLogin(session.token);

        // Signed in, whatever comes of the password: the reader can say no to the fingerprint, and a
        // device without a lock keeps none.
        const kept = rememberPassword && (await setCredsPasswd(session.name, password).then(() => true, () => false));
        if (!kept) await runAll([deleteCredsPasswd, () => setUsernameOnly(session.name)]).catch(() => {});

        setIsLoggedIn(true);
        await setLastLogin();
        showAlert(t('general_success'), t('screen_account_login_success'));
      } else {
        showAlert(
          t('screen_account_login_failed'),
          t('screen_account_login_failed_invalid_creds_or_server_error'),
        );
      }
    } catch (error) {
      console.error('Login error:', forLog(error));
      showAlert(
        t('screen_account_login_failed'),
        t('screen_account_login_failed_generic'),
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Tells AO3 first, then clears this phone whatever AO3 answered.
  const handleLogout = async () => {
    setIsLoading(true);
    try {
      const remote = await logout();

      setIsLoggedIn(false);
      setUsername('');
      setPassword('');
      setRememberPassword(false);
      if (remote === 'failed') {
        showAlert(t('general_error'), t('screen_account_logout_remote_failed'));
      }
    } catch (error) {
      console.error('Logout error:', forLog(error));
      showAlert(t('general_error'), t('screen_account_logout_failed'));
    } finally {
      setIsLoading(false);
    }
  };

  const showRememberPasswordInfo = () => {
    showAlert(
      t('screen_account_remember_password_modal_title'),
      t('screen_account_remember_password_modal_text'),
    );
  };

  const openForgotPassword = () => {
    Linking.openURL('https://archiveofourown.org/users/password/new');
  };

  const openGetInvited = () => {
    Linking.openURL('https://archiveofourown.org/invite_requests');
  };

  if (validating) {
    return (
      <SafeAreaView
        key={textScale}
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={currentTheme.primaryColor} />
        </View>
      </SafeAreaView>
    );
  }

  if (isLoggedIn) {
    return (
      <SafeAreaView
        key={textScale}
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        <View style={styles.header}>
          <BackButton onPress={onBack} color={currentTheme.textColor} page={{ content: 20 }} />
          <Text style={[styles.title_top, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('screen_account_title')}
          </Text>
        </View>

        <ScrollView contentContainerStyle={[styles.scrollContainer, column]}>
          <View style={styles.content}>
            <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
              {t('screen_account_status')}
            </Text>

            <View
              style={[
                styles.statusContainer,
                { backgroundColor: currentTheme.cardBackground },
              ]}
            >
              <Icon name="check-circle" size={48} color={currentTheme.successColor} />
              <Text
                style={[styles.statusText, { color: currentTheme.textColor }]}
              >
                {t('screen_account_logged_in_title')}
              </Text>
              <Text
                style={[
                  styles.statusSubtext,
                  { color: currentTheme.placeholderColor },
                ]}
              >
                {t('screen_account_logged_in_subtitle')}
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.secondaryButton,
                {
                  backgroundColor: currentTheme.cardBackground,
                  borderColor: currentTheme.borderColor,
                },
              ]}
              onPress={showSessionInfo}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.secondaryButtonText,
                  { color: currentTheme.textColor },
                ]}
              >
                {t('screen_account_check_session_button')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.logoutButton,
                { backgroundColor: currentTheme.accentFill },
              ]}
              onPress={handleLogout}
              disabled={isLoading}
              accessibilityRole="button"
              // The spinner takes the place of the text.
              accessibilityLabel={t('screen_account_logout')}
              accessibilityState={{ busy: isLoading }}
            >
              {isLoading ? (
                <ActivityIndicator color={currentTheme.onAccent} />
              ) : (
                <Text
                  style={[
                    styles.logoutButtonText,
                    { color: currentTheme.onAccent },
                  ]}
                >
                  {t('screen_account_logout')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>

        <Modal
          animationType="fade"
          transparent={true}
          visible={sessionInfo.visible}
          onRequestClose={hideSessionInfo}
        >
          <View style={styles.modalContainer} onAccessibilityEscape={hideSessionInfo}>
            <View
              style={[
                styles.modalContent,
                {
                  backgroundColor: currentTheme.cardBackground,
                  borderColor: currentTheme.borderColor,
                },
              ]}
            >
              <Text
                style={[styles.modalTitle, { color: currentTheme.textColor }]}
                accessibilityRole="header"
              >
                {t('screen_account_current_session')}
              </Text>
              <View style={styles.sessionInfoContainer}>
                <Text
                  style={[
                    styles.sessionLabel,
                    { color: currentTheme.placeholderColor },
                  ]}
                >
                  {t('screen_account_current_username')}
                </Text>
                <Text
                  style={[
                    styles.sessionValue,
                    {
                      color: currentTheme.textColor,
                      borderColor: currentTheme.borderColor,
                    },
                  ]}
                >
                  {sessionInfo.username}
                </Text>
              </View>

              {sessionInfo.hasSavedPassword && (
                <View style={styles.sessionInfoContainer}>
                  <Text
                    style={[
                      styles.sessionLabel,
                      { color: currentTheme.placeholderColor },
                    ]}
                  >
                    {t('screen_account_current_password')}
                  </Text>
                  <Text
                    style={[
                      styles.sessionValue,
                      {
                        color: currentTheme.textColor,
                        borderColor: currentTheme.borderColor,
                      },
                    ]}
                  >
                    {t('screen_account_password_saved')}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={[
                  styles.modalButton,
                  { backgroundColor: currentTheme.accentFill },
                ]}
                onPress={hideSessionInfo}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.modalButtonText,
                    { color: currentTheme.onAccent },
                  ]}
                >
                  {t('general_close')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <CustomAlert
          visible={alert.visible}
          title={alert.title}
          message={alert.message}
          onClose={hideAlert}
          theme={currentTheme}
        />
      </SafeAreaView>
    );
  }

  function onBack() {
    navigation.goBack();
  }

  return (
    <SafeAreaView
      key={textScale}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      <View style={styles.header}>
        <BackButton onPress={onBack} color={currentTheme.textColor} page={{ content: 20 }} />
        <Text style={[styles.title_top, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('screen_account_title')}
        </Text>
      </View>
      <ScrollView
        contentContainerStyle={[styles.scrollContainer, column]}
        // The keyboard of a tablet on its side covers the form.
        automaticallyAdjustKeyboardInsets={IS_TABLET}
      >
        <View style={styles.content}>
          <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('screen_account_text')}
          </Text>
          <Text style={[styles.privacyNote, { color: currentTheme.secondaryTextColor }]}>
            {t('screen_account_privacy_note')}
          </Text>

          <View style={styles.formContainer}>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: currentTheme.textColor }]}>
                {t('screen_account_username')}
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: currentTheme.inputBackground,
                    borderColor: currentTheme.borderColor,
                    color: currentTheme.textColor,
                  },
                ]}
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
                accessibilityLabel={t('screen_account_username')}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: currentTheme.textColor }]}>
                {t('screen_account_password')}
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: currentTheme.inputBackground,
                    borderColor: currentTheme.borderColor,
                    color: currentTheme.textColor,
                  },
                ]}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                textContentType="password"
                accessibilityLabel={t('screen_account_password')}
              />
            </View>

            <View style={styles.rememberContainer}>
              <TouchableOpacity
                style={styles.rememberButton}
                onPress={() => setRememberPassword(!rememberPassword)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: rememberPassword }}
              >
                <Icon
                  name={
                    rememberPassword ? 'check-box' : 'check-box-outline-blank'
                  }
                  size={24}
                  color={currentTheme.primaryColor}
                />
                <Text
                  style={[
                    styles.rememberText,
                    { color: currentTheme.textColor },
                  ]}
                >
                  {t('screen_account_remember_password')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={showRememberPasswordInfo}
                style={styles.infoButton}
                accessibilityRole="button"
                accessibilityLabel={`${t('screen_work_more_info')}, ${t(
                  'screen_account_remember_password',
                )}`}
              >
                <Icon
                  name="info-outline"
                  size={20}
                  color={currentTheme.placeholderColor}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[
                styles.loginButton,
                { backgroundColor: currentTheme.accentFill },
              ]}
              onPress={handleLogin}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel={isLoading ? t('screen_account_login_loading') : t('screen_account_login')}
              accessibilityState={{ busy: isLoading }}
            >
              <Text
                style={[
                  styles.loginButtonText,
                  { color: currentTheme.onAccent },
                ]}
              >
                {isLoading
                  ? t('screen_account_login_loading')
                  : t('screen_account_login')}
              </Text>
            </TouchableOpacity>

            <View style={styles.footerButtons}>
              <TouchableOpacity
                onPress={openForgotPassword}
                style={styles.footerButton}
                accessibilityRole="link"
              >
                <Text
                  style={[
                    styles.footerButtonText,
                    { color: currentTheme.primaryColor },
                  ]}
                >
                  {t('screen_account_forgot_password')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={openGetInvited}
                style={styles.footerButton}
                accessibilityRole="link"
              >
                <Text
                  style={[
                    styles.footerButtonText,
                    { color: currentTheme.primaryColor },
                  ]}
                >
                  {t('screen_account_get_invited')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      <CustomAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        onClose={hideAlert}
        theme={currentTheme}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  content: {
    flex: 1,
    padding: 20,
    justifyContent: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: "600",
    marginBottom: 30,
    textAlign: "center",
  },
  privacyNote: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: -18,
    marginBottom: 24,
    textAlign: "center",
  },
  header_title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
  },
  formContainer: {
    width: "100%",
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    marginBottom: 8,
    fontWeight: "500",
  },
  input: {
    borderWidth: hairline,
    borderRadius: radius.controlInner,
    padding: 12,
    fontSize: 16,
  },
  rememberContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 25,
  },
  rememberButton: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  rememberText: {
    fontSize: 16,
    marginLeft: 8,
  },
  infoButton: {
    padding: 5,
  },
  loginButton: {
    borderRadius: radius.controlInner,
    padding: 15,
    alignItems: "center",
    marginBottom: 20,
  },
  loginButtonText: {
    fontSize: 18,
    fontWeight: "600",
  },
  footerButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  footerButton: {
    padding: 10,
  },
  footerButtonText: {
    fontSize: 16,
  },
  statusContainer: {
    padding: 30,
    borderRadius: radius.surface,
    alignItems: "center",
    marginBottom: 20,
  },
  statusText: {
    fontSize: 20,
    fontWeight: "600",
    marginTop: 15,
  },
  statusSubtext: {
    fontSize: 16,
    marginTop: 5,
  },
  logoutButton: {
    borderRadius: radius.controlInner,
    padding: 15,
    alignItems: "center",
    marginTop: 10,
  },
  logoutButtonText: {
    fontSize: 18,
    fontWeight: "600",
  },
  secondaryButton: {
    borderRadius: radius.controlInner,
    padding: 15,
    alignItems: "center",
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontWeight: "600",
  },
  modalContainer: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    width: "80%",
    maxWidth: 480,
    padding: 20,
    borderRadius: radius.surface,
    borderWidth: hairline,
    ...dialogShadow,
    alignItems: "center",
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "600",
    marginBottom: 20,
  },
  sessionInfoContainer: {
    width: "100%",
    marginBottom: 20,
  },
  sessionLabel: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 5,
  },
  sessionValue: {
    fontSize: 16,
    padding: 10,
    borderWidth: hairline,
    borderRadius: radius.inset,
  },
  modalButton: {
    borderRadius: radius.controlInner,
    padding: 10,
    alignItems: "center",
    width: "100%",
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: "600",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  title_top: {
    fontSize: 24,
    fontWeight: "600",
    marginLeft: 16,
  },
});

export default LoginScreen;