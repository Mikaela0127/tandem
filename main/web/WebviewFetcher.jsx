import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { initialWindowMetrics, SafeAreaListener } from 'react-native-safe-area-context';
import Modal from '../components/common/AppModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import WebView from 'react-native-webview';
import { backdropColor, dialogShadow, hairline, radius } from '../utils/tokens';
import { useTranslation } from 'react-i18next';
import { IS_MAC, WEB_CONTENT_MODE } from '../utils/tablet';
import { hiddenFromScreenReader } from '../utils/accessibility';
import { useKeyCommands } from '../utils/keyCommands';
import { useBack } from '../utils/useBack';
import { RequestTimeoutError } from './ao3Pace';
import { PATIENCE_MS } from './pacedFetch';

// --- Queue ---

const queue = [];
let triggerNext = null;
let lastId = 0;

function enqueue(item) {
  queue.push({ ...item, id: (lastId += 1), source: { uri: item.url } });
  triggerNext?.();
}

export function fetchViaWebView(url, { cfWarning = false } = {}) {
  return new Promise((resolve, reject) => enqueue({ url, resolve, reject, cfWarning }));
}

// --- Error ---

export class WebViewFetchError extends Error {
  constructor(status, statusText, url) {
    super(`${status} ${statusText}`);
    this.name = 'WebViewFetchError';
    this.status = status;
    this.statusText = statusText;
    this.url = url;
    this.response = { status, statusText, url };
  }
}

// --- CF detection ---

// `failed`: the page came with a status Cloudflare uses for its checks. Without a check
// on it, it is AO3's own error page (overloaded, refused), not the page asked for.
// The page itself knows best with what status it came (from Android's web view 109 on): what the app has heard can be
// the status of the page before or after it. `failed` is for the others.
// A page that is not all there yet gives no answer, nor does the empty one before it.
// For a status without a page, Android's web view puts one of its own, which has no http address. That its load has
// ended is told at once, and not again when it is all there.
export const challengeDetection = failed => `
  (function() {
    if (/^chrome-error:/.test(document.URL)) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'failed' }));
      return;
    }
    if (!/^http/.test(document.URL) || document.readyState === 'loading') return;

    const isChallenge =
      typeof window._cf_chl_opt !== 'undefined' ||
      !!document.querySelector('script[src*="cdn-cgi/challenge-platform"]') ||
      !!document.querySelector('script[src*="challenges.cloudflare.com"]');

    if (isChallenge) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'challenge' }));
      return;
    }

    const entry = window.performance && window.performance.getEntriesByType('navigation')[0];
    const status = entry && entry.responseStatus;
    if (status ? status >= 400 : ${Boolean(failed)}) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'failed', status: status || undefined }));
      return;
    }

    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'success',
      body: document.documentElement.outerHTML,
      acceptedTos: localStorage.getItem('accepted_tos'),
    }));
  })();
  true;
`;

const CF_INTERIM_STATUSES = new Set([403, 503]);

export const ACCEPTED_TOS_KEY = 'accepted_tos';

// --- Component ---

// `onChallenge` is told whether a bot check is shown, which covers the app.
export default function WebviewFetcher({ theme, onChallenge }) {
  const { t } = useTranslation();
  // The request whose web view is there.
  const [shown, setShown] = useState(null);
  const [visible, setVisible] = useState(false);
  const [showCFWarning, setShowCFWarning] = useState(false);
  // This is outside the SafeAreaProvider.
  const [insets, setInsets] = useState(initialWindowMetrics?.insets);
  const webViewRef = useRef(null);
  const currentRef = useRef(null);
  const httpErrorRef = useRef(null);
  // The 403 or 503 of the page that is being looked at for a check.
  const interimErrorRef = useRef(null);
  // Whether the notice is open: a check waits behind it.
  const noticeOpenRef = useRef(false);
  // Android's web view waits for an answer for ever, and every request behind it would, too.
  const giveUpRef = useRef(null);

  const loadCurrent = () => {
    setVisible(false);
    setShown(currentRef.current);
  };

  const processNext = () => {
    if (currentRef.current || queue.length === 0) return;
    currentRef.current = queue.shift();
    httpErrorRef.current = null;
    giveUpRef.current = setTimeout(() => {
      // One last look, with two seconds for the answer: the page can be there, but for a picture that does not come.
      giveUpRef.current = setTimeout(() => settle(null, new RequestTimeoutError()), 2000);
      look();
    }, PATIENCE_MS);
    loadCurrent();
  };

  useEffect(() => {
    triggerNext = processNext;
    return () => { triggerNext = null; };
  }, []);

  useEffect(() => {
    onChallenge(visible);
  }, [visible, onChallenge]);

  const onWarningDismiss = () => {
    setShowCFWarning(false);
    noticeOpenRef.current = false;
    // The check is loaded behind the notice. It may have passed by itself meanwhile:
    // then this request is done, and the next one may have nothing to show.
    if (currentRef.current?.challenged) setVisible(true);
  };

  const settle = (value, error) => {
    const item = currentRef.current;
    currentRef.current = null;
    clearTimeout(giveUpRef.current);
    setShown(null);
    setVisible(false);
    error ? item?.reject(error) : item?.resolve(value);
    setTimeout(processNext, 150);
  };

  // Leaves the status where it is: the load of the page can still end.
  const look = () => {
    const err = httpErrorRef.current;

    if (err && !CF_INTERIM_STATUSES.has(err.status)) {
      settle(null, new WebViewFetchError(err.status, err.statusText, err.url));
      return;
    }

    if (err) interimErrorRef.current = err;
    webViewRef.current?.injectJavaScript(challengeDetection(err));
  };

  const onLoadEnd = () => {
    look();
    httpErrorRef.current = null;
  };

  const onHttpError = ({ nativeEvent }) => {
    httpErrorRef.current = {
      status: nativeEvent.statusCode,
      statusText: nativeEvent.description || String(nativeEvent.statusCode),
      url: nativeEvent.url,
    };
    currentRef.current.heard = httpErrorRef.current;
  };

  // Its page has the keys then, and nothing under it.
  useKeyCommands([], { active: !!shown && visible, blocks: true });
  // Back and the button leave the check, and not the page under it. Some pages show the words of the error. A second tap
  // can come when the next request has begun.
  const leaveCheck = () => {
    if (currentRef.current?.challenged) settle(null, new Error(t('ao3_block_title')));
  };
  useBack(leaveCheck, !!shown && visible);

  const onError = ({ nativeEvent }) => {
    settle(null, new WebViewFetchError(
      nativeEvent.code ?? 0,
      nativeEvent.description ?? 'Network error',
      nativeEvent.url,
    ));
  };

  // The system can end the process of a page to have its memory back, mostly while the app is away. What is left of
  // the page would cover the app and answer no tap.
  const onPageEnded = () => settle(null, new WebViewFetchError(0, 'The page has ended', currentRef.current?.url));

  const onMessage = ({ nativeEvent }) => {
    try {
      const data = JSON.parse(nativeEvent.data);
      if (data.type === 'challenge') {
        // Can come more than once for one check: iOS reports each change of the address.
        const item = currentRef.current;
        item.challenged = true;
        // The status that was looked at is that of the check. A newer one is that of the page behind it.
        if (httpErrorRef.current === interimErrorRef.current) httpErrorRef.current = null;
        // The reader has to do something now, and has all the time for it.
        clearTimeout(giveUpRef.current);
        if (item.cfWarning && !item.announced) {
          item.announced = true;
          noticeOpenRef.current = true;
          setShowCFWarning(true);
        } else if (!noticeOpenRef.current) {
          setVisible(true);
        }
        return;
      }
      if (data.type === 'failed') {
        const { heard, url } = currentRef.current;
        const error = data.status && heard?.status !== data.status
          ? { status: data.status, statusText: String(data.status), url }
          : heard ?? { status: 0, statusText: 'Network error', url };
        settle(null, new WebViewFetchError(error.status, error.statusText, error.url));
        return;
      }
      if (data.type === 'success') {
        if (data.acceptedTos) {
          AsyncStorage.setItem(ACCEPTED_TOS_KEY, data.acceptedTos).catch(() => {});
        }
        settle(data.body, null);
        return;
      }
      settle(null, new WebViewFetchError(0, data.error ?? 'WebView extraction failed', currentRef.current.url));
    } catch (e) {
      settle(null, e);
    }
  };

  // What a web view tells late, when its request has ended, is not for the next one.
  const ofShown = handler => event => {
    if (shown === currentRef.current) handler(event);
  };

  return (
    <>
      <Modal
        visible={showCFWarning}
        transparent
        animationType="fade"
        onRequestClose={onWarningDismiss}
      >
        <View style={styles.overlay} onAccessibilityEscape={onWarningDismiss}>
          <View style={[styles.modal, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
            <Text style={[styles.title, { color: theme.textColor }]} accessibilityRole="header">{t('ao3_block_title')}</Text>
            <ScrollView style={styles.scroll}>
              <Text style={[styles.body, { color: theme.secondaryTextColor }]}>
                {t('ao3_block_body')}{'\n\n'}{t('ao3_block_features')}
              </Text>
            </ScrollView>
            <Pressable style={[styles.button, { backgroundColor: theme.accentFill }]} onPress={onWarningDismiss} accessibilityRole="button">
              <Text style={[styles.buttonText, { color: theme.onAccent }]}>{t('ao3_block_ok')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {shown && (
        // It covers the app: while it loads unseen its page must stay silent.
        <View
          style={[styles.webviewBase, visible ? [styles.visible, { backgroundColor: theme.backgroundColor }] : styles.hidden]}
          accessibilityViewIsModal={visible}
          onAccessibilityEscape={leaveCheck}
          {...hiddenFromScreenReader(!visible)}
        >
          <SafeAreaListener style={StyleSheet.absoluteFill} onChange={metrics => setInsets(metrics.insets)} />
          {visible && (
            <View style={[styles.bar, { paddingTop: insets?.top, paddingRight: insets?.right, borderColor: theme.borderColor }]}>
              <TouchableOpacity
                style={styles.close}
                onPress={leaveCheck}
                accessibilityRole="button"
                accessibilityLabel={t('general_close')}
              >
                <Icon name="close" size={24} color={theme.iconColor} />
              </TouchableOpacity>
            </View>
          )}
          <WebView
            // A new one for each request: the last one can still be there, and its page would be taken for the answer.
            key={shown.id}
            ref={webViewRef}
            // Like the app's own requests, it says that it is on a Mac.
            contentMode={IS_MAC ? 'desktop' : WEB_CONTENT_MODE}
            source={shown.source}
            onLoadEnd={ofShown(onLoadEnd)}
            onHttpError={ofShown(onHttpError)}
            onError={ofShown(onError)}
            onRenderProcessGone={ofShown(onPageEnded)}
            onContentProcessDidTerminate={ofShown(onPageEnded)}
            onMessage={ofShown(onMessage)}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            cacheEnabled
            startInLoadingState={visible}
          />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  // WebView
  webviewBase: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 9999,
  },
  visible: {
    opacity: 1,
    pointerEvents: 'auto',
  },
  hidden: {
    opacity: 0,
    pointerEvents: 'none',
  },

  // Above AO3's page, with the button that leaves it
  bar: {
    alignItems: 'flex-end',
    borderBottomWidth: hairline,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Modal
  overlay: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modal: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    ...dialogShadow,
    padding: 24,
    gap: 12,
    maxWidth: 360,
    width: '100%',
    flexShrink: 1,
  },
  scroll: {
    flexGrow: 0,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  button: {
    marginTop: 4,
    borderRadius: radius.controlInner,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonText: {
    fontWeight: '600',
    fontSize: 15,
  },
});