// Translation in the chapter reader (translation design 8): the translate button, the
// progress line (with the cost estimate when a chapter waits for approval, design 10),
// the translation menu and the paragraph sheet, plus the glue between
// the reader WebView (main/reader/translationScript.js) and a reader session
// (main/translation/readerSession.ts). chapterReader.jsx only forwards `tr:` messages,
// calls onPageReady, injects `script`, and renders `button` and `overlay`.
//
// Nothing here logs: chapter text and translations must not reach a device log.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import { useNavigation } from '@react-navigation/native';
import { TRANSLATION_SCRIPT_BODY, translationCommandJs } from '../../reader/translationScript';
import { activeRuntime } from '../../translation/runtime';
import { translationCache } from '../../translation/cacheDb';
import { chapterKey as cacheChapterKey } from '../../translation/cache';
import { createReaderSession } from '../../translation/readerSession';
import { DEFAULT_COST_THRESHOLD, loadReaderPrefs, updateReaderPrefs } from '../../translation/readerPrefs';
import { pricingFor } from '../../translation/pricing';
import {
  batchOverheadTokens,
  estimateChapter,
  formatCount,
  formatMoneyRange,
  needsApproval,
} from '../../translation/estimate';
import { loadTranslationSettings } from '../../translation/configStore';
import { adviceFor } from '../../translation/setup';
import { database } from '../../storage/Database';
import { GlossaryStore } from '../../translation/glossary/store';

const MODES = ['bilingual', 'translation', 'original'];
// A sheet opened by a long press appears under the finger that is still pressing; the
// lift must not choose an item or close the sheet.
const SHEET_GUARD_MS = 400;
const STYLES = ['plain', 'muted', 'bar'];

// The waiting line's text: the estimate, then its notes.
function estimateLines(info, t) {
  const e = info?.estimate;
  if (e?.kind === 'unpriced') {
    return { text: t('translation_estimate_ask'), notes: [t('translation_estimate_unpriced', { model: info.model })] };
  }
  if (e?.kind !== 'priced') return { text: t('translation_estimate_ask'), notes: [] };
  const cost = formatMoneyRange(e.low, e.high, e.currency);
  const text =
    e.unit === 'tokens'
      ? t('translation_estimate_tokens', { amount: formatCount(e.tokens), cost, model: info.model, date: e.read })
      : t('translation_estimate_characters', { amount: formatCount(e.characters), cost, model: info.providerName, date: e.read });
  const notes = [];
  if (e.mayBeLowerWithCaching) notes.push(t('translation_estimate_caching'));
  if (e.rough) notes.push(t('translation_estimate_rough'));
  return { text, notes };
}

// Work context for the prompt from CO3's stored work. Tags are stored without their
// type, so only relationship tags (with '/' or ' & ') are recognised.
// The glossary lives in library.db (design 11, D1). A backup, export or import
// reopens the database, so the store follows the current connection. ensureSchema
// is idempotent and covers a database restored from an older backup.
let cachedStore = null;
export async function glossaryStore() {
  const db = await database.open();
  if (!cachedStore || cachedStore.db !== db) {
    const store = new GlossaryStore(db);
    await store.ensureSchema();
    cachedStore = { db, store };
  }
  return cachedStore.store;
}

// A glossary that cannot be read is no reason not to translate.
async function loadGlossary(workId, work) {
  try {
    const store = await glossaryStore();
    return await store.loadForWork({ workId: String(workId), fandoms: work.fandoms ?? [] });
  } catch {
    return undefined;
  }
}

async function workContext(workDAO, workId, fallbackTitle) {
  let work = null;
  try {
    work = await workDAO?.get(String(workId));
  } catch {
    work = null;
  }
  const tags = Array.isArray(work?.tags) ? work.tags.filter(x => typeof x === 'string') : [];
  return {
    title: String(work?.title || fallbackTitle || ''),
    fandoms: [],
    relationships: tags.filter(x => /\/| & /.test(x)).slice(0, 20),
    characters: [],
    rating: typeof work?.rating === 'string' ? work.rating : undefined,
  };
}

export function useChapterTranslation({ webViewRef, workId, chapterID, chapterKey, workTitle, workDAO, theme, t }) {
  const navigation = useNavigation();
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState('bilingual');
  const [style, setStyle] = useState('plain');
  const [progress, setProgress] = useState(null);
  // The estimate of the chapter waiting for approval, with the names it is shown with.
  const [estimate, setEstimate] = useState(null);
  const [startError, setStartError] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetSeg, setSheetSeg] = useState(null);
  const [declinedSeg, setDeclinedSeg] = useState(null);
  const sessionRef = useRef(null);
  const sheetOpenedAtRef = useRef(0);
  // The chapter whose page has reported ready (webview-ready). Compared with the
  // current key rather than reset by an effect, so effects that run again (a language
  // change, Fast Refresh) find the page still ready and restart the session.
  const readyKeyRef = useRef(null);
  const enabledRef = useRef(false);
  const prefsRef = useRef({ mode: 'bilingual', style: 'plain', costThreshold: DEFAULT_COST_THRESHOLD });
  const keyRef = useRef(chapterKey);
  keyRef.current = chapterKey;

  // The page acts only on commands carrying its own chapter key. Commands from a session
  // carry the key of the chapter it was made for, so a late one cannot reach the next
  // chapter's page.
  const sendTo = useCallback(
    (key, command) => {
      webViewRef.current?.injectJavaScript(translationCommandJs({ ...command, key }));
    },
    [webViewRef],
  );
  const send = useCallback(command => sendTo(keyRef.current, command), [sendTo]);
  // The page sends its segment list in answer to init; React Native takes one list per
  // init and ignores any other.
  const awaitingSegmentsRef = useRef(false);

  const stopSession = useCallback(() => {
    sessionRef.current?.dispose();
    sessionRef.current = null;
    setProgress(null);
    setEstimate(null);
  }, []);

  const start = useCallback(async () => {
    const key = keyRef.current;
    setStartError(null);
    try {
      const rt = await activeRuntime();
      if (!rt || key !== keyRef.current || !enabledRef.current) return;
      const db = await translationCache();
      const work = await workContext(workDAO, workId, workTitle);
      const glossary = await loadGlossary(workId, work);
      // The threshold may have changed in settings since the reader opened.
      const prefs = await loadReaderPrefs().catch(() => null);
      if (key !== keyRef.current || !enabledRef.current) return;
      if (prefs) prefsRef.current = { ...prefsRef.current, costThreshold: prefs.costThreshold };
      stopSession();
      const pricing = pricingFor(rt.providerId, rt.config.model);
      const overheadTokens = batchOverheadTokens({ target: rt.target, work, instructions: rt.config.instructions });
      sessionRef.current = createReaderSession(
        {
          key: cacheChapterKey(workId, chapterID, rt.target),
          work,
          instructions: rt.config.instructions,
          glossary,
        },
        {
          adapter: rt.adapter,
          scheduler: rt.scheduler,
          limits: rt.limits,
          db,
          providerId: rt.providerId,
          send: command => sendTo(key, command),
          onProgress: p => {
            if (key === keyRef.current) setProgress(p);
          },
          onTermCheck: counts => {
            glossaryStore()
              .then(store => store.recordChecks(counts))
              .catch(() => {});
          },
          // A chapter whose estimate is above the reader's threshold waits (design 10).
          approve: ({ chars, segments }) => {
            const e = estimateChapter({ chars, segments, pricing, limits: rt.limits, overheadTokens });
            const ask = needsApproval(e, prefsRef.current.costThreshold);
            if (ask && key === keyRef.current) {
              setEstimate({ estimate: e, model: rt.config.model, providerName: rt.providerName });
            }
            return !ask;
          },
        },
      );
      awaitingSegmentsRef.current = true;
      sendTo(key, {
        cmd: 'init',
        target: rt.target,
        mode: prefsRef.current.mode,
        style: prefsRef.current.style,
        labels: { retry: t('translation_reader_retry'), declined: t('translation_reader_declined') },
      });
    } catch (e) {
      const advice = adviceFor(e);
      setStartError(advice.detail ? `${t(advice.key)} ${advice.detail}` : t(advice.key));
    }
  }, [workDAO, workId, workTitle, chapterID, sendTo, stopSession, t]);

  // Per-work switch and display preferences.
  useEffect(() => {
    let alive = true;
    loadReaderPrefs().then(prefs => {
      if (!alive) return;
      prefsRef.current = { mode: prefs.mode, style: prefs.style, costThreshold: prefs.costThreshold };
      setMode(prefs.mode);
      setStyle(prefs.style);
      const on = prefs.works[String(workId)] === true;
      enabledRef.current = on;
      setEnabled(on);
      if (on && readyKeyRef.current === keyRef.current) start();
    });
    return () => {
      alive = false;
    };
  }, [workId, start]);

  // A new chapter: the old session stops; the new page reports ready.
  useEffect(() => () => stopSession(), [chapterKey, stopSession]);

  const onPageReady = useCallback(() => {
    readyKeyRef.current = keyRef.current;
    if (enabledRef.current) start();
  }, [start]);

  const onMessage = useCallback(
    data => {
      if (typeof data?.type !== 'string' || !data.type.startsWith('tr:')) return false;
      if (data.key !== keyRef.current) return true;
      const session = sessionRef.current;
      switch (data.type) {
        case 'tr:segments':
          if (!awaitingSegmentsRef.current) break;
          awaitingSegmentsRef.current = false;
          session?.onSegments(data.segments);
          break;
        case 'tr:visible':
          session?.onVisible(data.first, data.last);
          break;
        case 'tr:retry':
          session?.retry(data.seg);
          break;
        case 'tr:declined':
          sheetOpenedAtRef.current = Date.now();
          setDeclinedSeg(data.seg);
          break;
        case 'tr:longpress':
          if (session?.texts(data.seg)) {
            sheetOpenedAtRef.current = Date.now();
            setSheetSeg(data.seg);
          }
          break;
      }
      return true;
    },
    [],
  );

  const setOn = useCallback(
    async on => {
      enabledRef.current = on;
      setEnabled(on);
      await updateReaderPrefs(p => {
        if (on) p.works[String(workId)] = true;
        else delete p.works[String(workId)];
      });
      if (on) {
        if (readyKeyRef.current === keyRef.current) start();
      } else {
        stopSession();
        send({ cmd: 'clear' });
        setStartError(null);
      }
    },
    [workId, start, stopSession, send],
  );

  const onButtonPress = useCallback(async () => {
    if (!enabled) {
      const settings = await loadTranslationSettings();
      if (!settings.activeId) {
        navigation.navigate('TranslationSetup');
        return;
      }
    }
    setOn(!enabled);
  }, [enabled, navigation, setOn]);

  const choose = useCallback(
    async (nextMode, nextStyle) => {
      prefsRef.current = { ...prefsRef.current, mode: nextMode, style: nextStyle };
      setMode(nextMode);
      setStyle(nextStyle);
      send({ cmd: 'mode', mode: nextMode, style: nextStyle });
      await updateReaderPrefs(p => {
        p.mode = nextMode;
        p.style = nextStyle;
      });
    },
    [send],
  );

  const copy = useCallback(
    which => {
      const texts = sessionRef.current?.texts(sheetSeg);
      setSheetSeg(null);
      const text = texts ? texts[which] : '';
      if (!text) return;
      Clipboard.setString(text);
      Toast.show({ type: 'success', text1: t('translation_reader_copied') });
    },
    [sheetSeg, t],
  );

  const button = (
    <TouchableOpacity
      onPress={onButtonPress}
      onLongPress={() => {
        sheetOpenedAtRef.current = Date.now();
        setMenuOpen(true);
      }}
      style={styles.topButton}
      accessibilityRole="button"
      accessibilityLabel={t('translation_reader_button')}
      accessibilityState={{ selected: enabled }}
    >
      <Icon name="translate" size={24} color={enabled ? theme.primaryColor : theme.iconColor} />
    </TouchableOpacity>
  );

  let line = null;
  if (enabled && startError) {
    line = { text: startError, action: 'settings' };
  } else if (enabled && progress && progress.total > 0) {
    if (progress.error) {
      const advice = adviceFor(progress.error);
      line = { text: advice.detail ? `${t(advice.key)} ${advice.detail}` : t(advice.key), action: 'settings' };
    } else if (progress.approval) {
      line = { ...estimateLines(estimate, t), action: 'approve' };
    } else if (progress.running) {
      line = { text: t('translation_reader_progress', { done: progress.done, total: progress.total }), action: 'stop' };
    } else if (progress.stopped && progress.done < progress.total) {
      line = { text: t('translation_reader_stopped', { done: progress.done, total: progress.total }), action: 'resume' };
    } else if (progress.failed > 0) {
      line = { text: t('translation_reader_failed', { count: progress.failed }), action: null };
    }
  }

  const settled = () => Date.now() - sheetOpenedAtRef.current >= SHEET_GUARD_MS;
  const sheet = (visible, onClose, children) => (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={() => settled() && onClose()}>
        <Pressable style={[styles.sheet, { backgroundColor: theme.cardBackground }]}>{children}</Pressable>
      </Pressable>
    </Modal>
  );
  const item = (label, onPress, selected = false) => (
    <TouchableOpacity key={label} style={styles.item} onPress={() => settled() && onPress()}>
      <Text style={[styles.itemText, { color: selected ? theme.primaryColor : theme.textColor }]}>{label}</Text>
      {selected ? <Icon name="check" size={20} color={theme.primaryColor} /> : null}
    </TouchableOpacity>
  );

  const overlay = (
    <>
      {line && line.action === 'approve' ? (
        <View style={[styles.line, styles.lineColumn, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
          <Text style={[styles.estimateText, { color: theme.textColor }]}>{line.text}</Text>
          {line.notes.map(note => (
            <Text key={note} style={[styles.estimateNote, { color: theme.secondaryTextColor }]}>
              {note}
            </Text>
          ))}
          <View style={styles.lineActions}>
            <TouchableOpacity accessibilityRole="button" onPress={() => sessionRef.current?.stop()}>
              <Text style={[styles.lineAction, { color: theme.secondaryTextColor }]}>{t('translation_estimate_not_now')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => sessionRef.current?.approve()}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_estimate_translate')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : line ? (
        <View style={[styles.line, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
          <Text style={[styles.lineText, { color: theme.textColor }]} numberOfLines={2}>
            {line.text}
          </Text>
          {line.action === 'stop' ? (
            <TouchableOpacity onPress={() => sessionRef.current?.stop()}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_stop')}</Text>
            </TouchableOpacity>
          ) : null}
          {line.action === 'resume' ? (
            <TouchableOpacity onPress={() => sessionRef.current?.resume()}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_resume')}</Text>
            </TouchableOpacity>
          ) : null}
          {line.action === 'settings' ? (
            <TouchableOpacity onPress={() => navigation.navigate('TranslationSettings')}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_settings')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {sheet(menuOpen, () => setMenuOpen(false), (
        <>
          <Text style={[styles.sheetTitle, { color: theme.textColor }]}>{t('translation_reader_menu_title')}</Text>
          {MODES.map(m => item(t(`translation_reader_mode_${m}`), () => choose(m, style), mode === m))}
          <Text style={[styles.sheetSub, { color: theme.secondaryTextColor }]}>{t('translation_reader_style_title')}</Text>
          {STYLES.map(s => item(t(`translation_reader_style_${s}`), () => choose(mode, s), style === s))}
          <View style={[styles.rule, { backgroundColor: theme.borderColor }]} />
          {enabled
            ? item(t('translation_reader_retranslate_chapter'), () => {
                setMenuOpen(false);
                sessionRef.current?.retranslateChapter();
              })
            : null}
          {item(enabled ? t('translation_reader_turn_off') : t('translation_reader_turn_on'), () => {
            setMenuOpen(false);
            onButtonPress();
          })}
          {item(t('translation_reader_settings'), () => {
            setMenuOpen(false);
            navigation.navigate('TranslationSettings');
          })}
        </>
      ))}

      {sheet(sheetSeg != null, () => setSheetSeg(null), (
        <>
          {item(t('translation_reader_para_retranslate'), () => {
            sessionRef.current?.retranslate(sheetSeg);
            setSheetSeg(null);
          })}
          {item(t('translation_reader_copy_translation'), () => copy('translation'))}
          {item(t('translation_reader_copy_original'), () => copy('source'))}
          {mode === 'translation'
            ? item(t('translation_reader_show_original'), () => {
                send({ cmd: 'toggleOriginal', seg: sheetSeg });
                setSheetSeg(null);
              })
            : null}
        </>
      ))}

      {sheet(declinedSeg != null, () => setDeclinedSeg(null), (
        <>
          <Text style={[styles.sheetBody, { color: theme.textColor }]}>{t('translation_reader_declined_hint')}</Text>
          {item(t('translation_reader_retry'), () => {
            sessionRef.current?.retry(declinedSeg);
            setDeclinedSeg(null);
          })}
          {item(t('translation_reader_settings'), () => {
            setDeclinedSeg(null);
            navigation.navigate('TranslationSettings');
          })}
        </>
      ))}
    </>
  );

  return { script: TRANSLATION_SCRIPT_BODY, onMessage, onPageReady, button, overlay };
}

const styles = StyleSheet.create({
  topButton: { padding: 8, marginLeft: 8 },
  line: {
    position: 'absolute',
    left: 16,
    right: 16,
    // Above CO3's comments button (bottom 90, 50 high) and the bottom bar.
    bottom: 152,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  lineText: { flex: 1, fontSize: 14 },
  lineAction: { fontSize: 14, fontWeight: '600', marginLeft: 12 },
  lineColumn: { flexDirection: 'column', alignItems: 'stretch' },
  estimateText: { fontSize: 14, lineHeight: 20 },
  estimateNote: { fontSize: 13, lineHeight: 18, marginTop: 4 },
  lineActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingVertical: 12, paddingBottom: 32 },
  sheetTitle: { fontSize: 18, fontWeight: '600', paddingHorizontal: 20, paddingVertical: 8 },
  sheetSub: { fontSize: 13, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  sheetBody: { fontSize: 15, paddingHorizontal: 20, paddingVertical: 10, lineHeight: 21 },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 13 },
  itemText: { fontSize: 16 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
});
