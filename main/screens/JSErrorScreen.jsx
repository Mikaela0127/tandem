import React, { useContext } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Button,
  TouchableOpacity,
  Linking,
  BackHandler,
  Platform,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { AppContext, navigationRef } from '../app';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { projectLink } from '../constant';
import { hairline, radius } from '../utils/tokens';
import { column } from '../utils/tablet';
import { forLog } from '../web/hideFromLog';

function ErrButton({ currentTheme, onClick, title, accessibilityRole = 'button' }) {
  return (
    <TouchableOpacity
      activeOpacity={0.5}
      onPress={onClick}
      style={{ flex: 1 }}
      accessibilityRole={accessibilityRole}
    >
      <View
        style={[
          styles.errButton,
          {
            backgroundColor: currentTheme.backgroundColor,
            borderColor: currentTheme.borderColor,
          },
        ]}
      >
        <Text style={[styles.errButtonText, { color: currentTheme.textColor }]}>
          {title}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

class JSErrorScreenInner extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Error caught by boundary:', forLog(error), errorInfo);
  }

  render() {
    const { currentTheme, t } = this.props;

    if (this.state.hasError) {
      return (
        <SafeAreaView
          style={[
            styles.background,
            { backgroundColor: currentTheme.backgroundColor },
          ]}
        >
          <View
            style={[
              styles.header,
              { backgroundColor: currentTheme.warningBackground },
            ]}
          >
            <Text
              style={[styles.header1, { color: currentTheme.textColor }]}
              accessibilityRole="header"
            >
              {t('screen_js_error_h1')}
            </Text>
            <Text style={[styles.header2, { color: currentTheme.textColor }]}>
              {t('screen_js_error_h2')}
            </Text>
          </View>
          <View style={[styles.container, column]}>
            <View
              style={[
                styles.errorMsg,
                { backgroundColor: currentTheme.inputBackground },
              ]}
            >
              <Text style={{ color: currentTheme.textColor }}>
                {this.state.error?.message || t('screen_js_error_unknown')}
              </Text>
            </View>
            <ScrollView
              style={[
                styles.traceContainer,
                {
                  backgroundColor: currentTheme.inputBackground,
                  borderColor: currentTheme.borderColor,
                },
              ]}
            >
              <Text style={{ color: currentTheme.textColor }}>
                {this.state.error?.stack}
              </Text>
            </ScrollView>
            <View style={styles.errBtnRow}>
              {projectLink() ? (
                <ErrButton
                  currentTheme={currentTheme}
                  title={t('screen_js_error_github')}
                  accessibilityRole="link"
                  onClick={() => {
                    Linking.openURL(projectLink('/issues'));
                  }}
                />
              ) : null}
              <ErrButton
                currentTheme={currentTheme}
                title={t('screen_js_error_copy')}
                onClick={() => {
                  Clipboard.setString(
                    this.state.error?.stack ||
                      this.state.error?.message ||
                      t('screen_js_error_unknown'),
                  );
                }}
              />
            </View>
            <View style={styles.errBtnRow}>
              {/* exitApp does nothing anywhere else. */}
              {Platform.OS === 'android' ? (
                <ErrButton
                  currentTheme={currentTheme}
                  title={t('screen_js_error_close')}
                  onClick={() => {
                    BackHandler.exitApp();
                  }}
                />
              ) : null}
              <ErrButton
                currentTheme={currentTheme}
                title={t('screen_js_error_recover')}
                onClick={() => {
                  this.setState({ hasError: false, error: null }, () => {
                    if (
                      navigationRef?.isReady() &&
                      navigationRef?.canGoBack()
                    ) {
                      navigationRef.goBack();
                    }
                  });
                }}
              />
            </View>
          </View>
        </SafeAreaView>
      );
    }

    return this.props.children;
  }
}

export function JSErrorScreen({ children }) {
  const { currentTheme } = useContext(AppContext);
  const { t } = useTranslation();

  return (
    <JSErrorScreenInner currentTheme={currentTheme} t={t}>
      {children}
    </JSErrorScreenInner>
  );
}

const styles = StyleSheet.create({
  background: {
    alignItems: 'center',
    alignContent: 'center',
    flexDirection: 'column',
    flex: 1,
  },
  container: {
    padding: 16,
    gap: 10,
    flex: 1
  },
  header: {
    borderBottomRightRadius: radius.surface,
    borderBottomLeftRadius: radius.surface,
  },
  header1: {
    textAlign: 'center',
    fontSize: 40,
    paddingTop: 10,
  },
  header2: {
    textAlign: 'center',
    fontSize: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  errorMsg: {
    borderRadius: radius.inset,
    padding: 8,
  },
  traceContainer: {
    borderRadius: radius.inset,
    padding: 8,
    borderWidth: hairline,
    flex: 1
  },
  errBtnRow: {
    flex: 0,
    flexDirection: 'row',
    gap: 8,
  },
  errButton: {
    borderWidth: 1,
    borderRadius: radius.controlInner,
    padding: 8,
  },
  errButtonText: {
    textAlign: 'center',
    fontSize: 16,
  }
});
