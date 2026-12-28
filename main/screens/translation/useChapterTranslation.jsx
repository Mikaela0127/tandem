// Translation in the chapter reader (translation design 8): the translate button, the
// progress line (with the cost estimate when a chapter waits for approval, design 10, and before
// that the question about an author's wish that the work is not translated), the translation menu
// and the paragraph sheet, plus the glue between
// the reader WebView (main/reader/translationScript.js) and a reader session
// (main/translation/readerSession.ts). chapterReader.jsx only forwards `tr:` messages,
// calls onPageReady, injects `script`, and renders `button`, `overlay` and, in a panel
// of its own on a tablet, `menu`.
//
// Nothing here logs: chapter text and translations must not reach a device log.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Modal from '../../components/common/AppModal';
import { useDialogInsets } from '../../utils/dialogInsets';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Clipboard from '@react-native-clipboard/clipboard';
import Toast from 'react-native-toast-message';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { TRANSLATION_SCRIPT_BODY, translationCommandJs } from '../../reader/translationScript';
import { activeRuntime } from '../../translation/runtime';
import { translationCache } from '../../translation/cacheDb';
import { chapterKey as cacheChapterKey, recentOutputRatios } from '../../translation/cache';
import { createReaderSession } from '../../translation/readerSession';
import { isStopped, loadStopped, onStop, setStopped, stopChapter, stopName } from '../../translation/stoppedChapters';
import { authorWish } from '../../translation/authorWishes';
import { noteSwitch, noteWish, onSwitchedOff, saidYes, sayYes, switchedOff, switchedTo, wishToAsk } from '../../translation/wishAnswers';
import { DEFAULT_COST_THRESHOLD, loadReaderPrefs, updateReaderPrefs } from '../../translation/readerPrefs';
import { pricingFor } from '../../translation/pricing';
import { batchOverheadTokens, calibratedOutputRatio, estimateChapter, needsApproval } from '../../translation/estimate';
import { loadTranslationSettings } from '../../translation/configStore';
import { messageIn } from '../../translation/providers/http';
import { cannotRead } from '../../translation/tags/translator';
import { adviceFor } from '../../translation/setup';
import { glossaryStore, loadGlossary, workContext } from './glossaryShared';
import { wishBefore } from './wholeWorkJobs';
import { estimateLines } from './estimateText';
import { useReadOut } from './useReadOut';
import { nameCandidates } from '../../translation/glossary/candidates';
import { providerNeedsGoogleAttribution } from '../../translation/attribution';
import { useSecondaryClick } from '../../utils/keyCommands';
import { bottomSheet, IS_TABLET } from '../../utils/tablet';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';

const MODES = ['bilingual', 'translation', 'original'];
// A sheet opened by a long press appears under the finger that is still pressing; the
// lift must not choose an item or close the sheet.
const SHEET_GUARD_MS = 400;
// The reader's bar at the top, with some room.
const TOP_BAR = 64;
const STYLES = ['plain', 'muted', 'bar'];

// What a session takes from the translation settings: the active configuration and the
// target language. runtime.ts compares configurations by the same JSON.
function settingsSignature(config, target) {
  return JSON.stringify([config ?? null, target]);
}

function adviceLine(error, t) {
  const { key, detail } = adviceFor(error);
  const said = detail && messageIn(detail);
  return said ? `${t(key)} ${said}` : t(key);
}

// The line's actions are bare text; this brings them to a comfortable touch size.
const ACTION_HIT_SLOP = { top: 12, bottom: 12, left: 6, right: 6 };

// Whether a chapter is stopped, by the progress of its session and what it was `before`. The page's list
// has to be there. A stop lasts until the question about the cost of going on is answered, and ends when
// all of the chapter is translated.
const staysStopped = (p, before) =>
  p.total && !(before && p.approval) ? p.stopped && p.done < p.total : before;

// Whether translation is on in each open reader: that holds for its next chapters, whatever another reader of
// the work has switched on since. By the navigation of the screen, as this hook is mounted anew for each chapter.
const shownIn = new WeakMap();

// A storage failure loses only the saved switch.
const storeSwitch = (workId, on) =>
  updateReaderPrefs(p => {
    if (on) p.works[String(workId)] = true;
    else delete p.works[String(workId)];
  }).catch(() => {});

// `html` is the chapter as AO3 has it, before the reader's word rules; `firstChapterID` and `lastChapterID` are
// those of the work.
export function useChapterTranslation({ webViewRef, workId, chapterID, firstChapterID, lastChapterID, chapterKey, html, workTitle, workDAO, isIncognitoMode, theme, t, lineBottom = 16, onOpenMenu, onMenuAction }) {
  const navigation = useNavigation();
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState('bilingual');
  const [style, setStyle] = useState('plain');
  const [progress, setProgress] = useState(null);
  // The estimate of the chapter waiting for approval, with the names it is shown with. Null for one
  // that is not sent at all, as the engine cannot read it.
  const [estimate, setEstimate] = useState(null);
  // While the reader is asked about the author's wish: { words, byHand }, the latter when something that they
  // have asked for waits for the answer.
  const [wish, setWish] = useState(null);
  const [startError, setStartError] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const dialogInsets = useDialogInsets();
  // Between the bar at the top and the place of the line: large text in a low window can
  // be higher.
  const lineRoom = Math.max(140, useWindowDimensions().height - dialogInsets.top - TOP_BAR - lineBottom);
  const [sheetSeg, setSheetSeg] = useState(null);
  const [declinedSeg, setDeclinedSeg] = useState(null);
  // The text of the line that the reader has put away.
  const [dismissed, setDismissed] = useState(null);
  // "Add a name to the glossary": { candidates, source, target, kind } while open.
  const [addName, setAddName] = useState(null);
  const sessionRef = useRef(null);
  // The work's tags and the glossary the session uses, to reload it after a change.
  const tagsRef = useRef([]);
  // Another work's tags must not reach this one's glossary screen.
  useEffect(() => {
    tagsRef.current = [];
  }, [workId]);
  const glossaryRef = useRef(undefined);
  const sheetOpenedAtRef = useRef(0);
  // The chapter whose page has reported ready (webview-ready). Compared with the
  // current key rather than reset by an effect, so effects that run again (a language
  // change, Fast Refresh) find the page still ready and restart the session.
  const readyKeyRef = useRef(null);
  const enabledRef = useRef(false);
  // How often the reader has turned the switch here.
  const turnsRef = useRef(0);
  // A turn that waits to be stored, until it is known whether incognito mode is on.
  const unstoredRef = useRef(null);
  const prefsRef = useRef({ mode: 'bilingual', style: 'plain', costThreshold: DEFAULT_COST_THRESHOLD });
  // What the reader has chosen of these since they were asked for: that is newer than what was stored.
  const chosenRef = useRef({});
  const keyRef = useRef(chapterKey);
  keyRef.current = chapterKey;
  // Each start() takes a number; only the latest may make a session or show an error,
  // so overlapping starts make one session and a start left over from a switch-off or
  // an unmount makes none.
  const startGenRef = useRef(0);
  // The settings the running session was made with (settingsSignature), to rebuild it
  // when they change.
  const sessionSignatureRef = useRef(null);
  const savingRef = useRef(false);

  // The page acts only on commands carrying its own chapter key. Commands from a session
  // carry the key of the chapter it was made for, so a late one cannot reach the next
  // chapter's page.
  const sendTo = useCallback(
    (key, command) => {
      webViewRef.current?.injectJavaScript(translationCommandJs({ ...command, key }));
    },
    [webViewRef],
  );
  const show = useCallback(
    on => {
      enabledRef.current = on;
      shownIn.set(navigation, { workId, on });
      setEnabled(on);
    },
    [navigation, workId],
  );
  const send = useCallback(command => sendTo(keyRef.current, command), [sendTo]);
  // The page sends its segment list in answer to init; React Native takes one list per
  // init and ignores any other.
  const awaitingSegmentsRef = useRef(false);

  // Whether the reader has stopped the translation of this chapter. Every later session of the
  // chapter stays stopped, whatever it was made for: going on could cost them money, so only they
  // can say so, on the line or by switching translation on again. stoppedChapters.ts knows it when the
  // chapter is opened another time; this one is for another language, chosen while it is open.
  const stoppedRef = useRef(false);
  // What the list of stopped chapters says of it, in the language of the running session.
  const markedRef = useRef(false);
  const nameRef = useRef(null);
  // A stop also ends what waits here for the yes about the author's wish.
  useEffect(() => onStop(() => nameRef.current, () => { heldRef.current = new Map(); sessionRef.current?.stop(); }), []);
  const stop = () => stopChapter(nameRef.current, incognitoRef.current === false);
  // Translation was switched on in this chapter, and no session has been made since.
  const switchedOnRef = useRef(false);
  // Null while it is not known.
  const incognitoRef = useRef(null);
  incognitoRef.current = isIncognitoMode;

  // The author's wish on this page is known for the whole work from now on, also with translation off.
  const pageWish = useMemo(() => authorWish({ page: html }), [html]);
  const pageWishRef = useRef(null);
  pageWishRef.current = pageWish;
  useEffect(() => {
    if (pageWish) noteWish(workId, pageWish, isIncognitoMode === false);
  }, [workId, pageWish, isIncognitoMode]);
  useEffect(() => {
    const unstored = unstoredRef.current;
    if (!unstored || isIncognitoMode == null) return;
    unstoredRef.current = null;
    if (isIncognitoMode === false) storeSwitch(unstored.workId, unstored.on);
  }, [isIncognitoMode]);
  // The words that the running session has to ask about before it sends anything, until there is a yes. Both
  // count for the work: another page can have shown the words, or got the yes, since the session was made.
  const wishRef = useRef(null);
  const storedRef = useRef(null); // the preferences, as start() has read them
  const mustAsk = useCallback(() => {
    if (saidYes(workId)) return false;
    wishRef.current = wishRef.current ?? wishToAsk(workId, storedRef.current, null);
    return wishRef.current != null;
  }, [workId]);
  // The question can come under a finger that has just tapped something else there (see settled).
  const askWish = useCallback(byHand => {
    sheetOpenedAtRef.current = Date.now();
    setWish(asked => ({ words: wishRef.current, byHand: byHand || !!asked?.byHand }));
  }, []);

  // Whether the running session's engine cannot read the work. A paragraph that the reader asks for goes
  // out without the session's question, so it is asked here, and so is the one about the author's wish: till
  // the yes these wait in `heldRef`, each once.
  const unreadableRef = useRef(false);
  const heldRef = useRef(new Map());
  const askFor = useCallback(
    (what, seg) => {
      if (unreadableRef.current) Toast.show({ type: 'error', text2: t('translation_ask_language') });
      else if (sessionRef.current && mustAsk()) {
        heldRef.current.set(`${what} ${seg}`, [what, seg]);
        askWish(true);
      } else sessionRef.current?.[what](seg);
    },
    [t, mustAsk, askWish],
  );
  // A session that goes on after Stop or an error can have asked before, and does not ask again. One whose engine
  // cannot read the work does, and the line says so.
  const resume = useCallback(() => {
    if (unreadableRef.current) sessionRef.current?.resume();
    else askFor('resume');
  }, [askFor]);
  // After the yes: what was asked for by hand goes, and the chapter once the question about its cost is
  // settled too.
  const goOn = useCallback(() => {
    const held = heldRef.current;
    heldRef.current = new Map();
    wishRef.current = null;
    setWish(null);
    held.forEach(([what, seg]) => sessionRef.current?.[what](seg));
    sessionRef.current?.ask();
  }, []);

  const stopSession = useCallback(() => {
    if (sessionRef.current) {
      const p = sessionRef.current.progress();
      stoppedRef.current = staysStopped(p, p.total ? markedRef.current : p.stopped);
    }
    sessionRef.current?.dispose();
    sessionRef.current = null;
    heldRef.current = new Map();
    setProgress(null);
    setEstimate(null);
    setWish(null);
  }, []);

  const endTranslation = useCallback(() => {
    stopSession();
    send({ cmd: 'clear' });
    setStartError(null);
  }, [stopSession, send]);

  // The switch belongs to the work, and another reader of it can lie over this one: if it was turned off
  // there, this one is off too. Never the other way round, as that would send text that nobody here asked for.
  const followSwitchOff = useCallback(() => {
    if (!enabledRef.current || !switchedOff(workId)) return;
    startGenRef.current += 1;
    show(false);
    endTranslation();
  }, [workId, show, endTranslation]);
  // While this one is covered it goes on translating: that ends at once. All else waits until it is in front,
  // as translation can be on again by then.
  useEffect(
    () =>
      onSwitchedOff(id => {
        if (id !== Number(workId) || !enabledRef.current) return;
        startGenRef.current += 1;
        stopSession();
      }),
    [workId, stopSession],
  );

  const start = useCallback(async () => {
    const gen = ++startGenRef.current;
    const key = keyRef.current;
    const current = () => gen === startGenRef.current && key === keyRef.current && enabledRef.current;
    setStartError(null);
    try {
      const rt = await activeRuntime();
      if (!current()) return;
      // No active configuration any more: a running session would go on with the one
      // the reader removed.
      if (!rt) {
        stopSession();
        return;
      }
      const db = await translationCache();
      const { tags, language, wish: workWish, ...work } = await workContext(workDAO, workId, workTitle);
      const glossary = await loadGlossary(workId, tags);
      // Now, not when names are counted: a restored backup brings other glossaries.
      const termStore = glossaryStore().catch(() => null);
      // The threshold may have changed in settings since the reader opened.
      const prefs = await loadReaderPrefs().catch(() => null);
      // Output per source character measured on this model's recent calls (design 10).
      const outputRatio = await recentOutputRatios(db, rt.providerId, rt.config.model).then(calibratedOutputRatio, () => null);
      const stoppedChapters = await loadStopped();
      // The notes for the whole work stand on its first and its last page, and these can be on the device
      // without having been opened.
      if (!(pageWishRef.current ?? workWish) && !wishToAsk(workId, prefs, null)) {
        await wishBefore(workId, null, [firstChapterID, lastChapterID].filter(id => id !== chapterID));
      }
      if (!current()) return;
      tagsRef.current = tags;
      glossaryRef.current = glossary;
      if (prefs) {
        prefsRef.current = { ...prefsRef.current, costThreshold: prefs.costThreshold };
        storedRef.current = prefs;
      }
      stopSession();
      unreadableRef.current = cannotRead(rt.adapter.kind, language);
      wishRef.current = wishToAsk(workId, prefs, pageWishRef.current ?? workWish);
      sessionSignatureRef.current = settingsSignature(rt.config, rt.target);
      const name = stopName(workId, chapterID, rt.target);
      nameRef.current = name;
      const mark = stopped => setStopped(name, stopped, incognitoRef.current === false);
      markedRef.current = isStopped(stoppedChapters, name);
      if (switchedOnRef.current && markedRef.current) mark((markedRef.current = false));
      // It can be known only since the app was started: from incognito mode, or as storing it failed.
      if (markedRef.current) mark(true);
      switchedOnRef.current = false;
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
          // The credit line follows the provider of each translation shown, cached ones
          // included, not the provider active now (ML Kit on Android; attribution.ts).
          credit: providerId => providerNeedsGoogleAttribution(providerId, Platform.OS),
          send: command => sendTo(key, command),
          onProgress: p => {
            if (key === keyRef.current) setProgress(p);
            const stopped = staysStopped(p, markedRef.current);
            if (stopped !== markedRef.current) mark((markedRef.current = stopped));
          },
          onTermCheck: counts => {
            termStore.then(store => store?.recordChecks(counts)).catch(() => {});
          },
          // A chapter of a work that its author wants untranslated waits, and one whose estimate is above
          // the reader's threshold (design 10).
          approve: ({ chars, segments }) => {
            if (unreadableRef.current || mustAsk()) {
              if (key === keyRef.current) setEstimate(null);
              if (key === keyRef.current && !unreadableRef.current) askWish(false);
              return false;
            }
            const e = estimateChapter({ chars, segments, pricing, limits: rt.limits, overheadTokens, outputRatio });
            const ask = needsApproval(e, prefsRef.current.costThreshold);
            if (ask && key === keyRef.current) {
              // It can come under a finger, too: in the place of "Continue" or "Retry".
              sheetOpenedAtRef.current = Date.now();
              setEstimate({ estimate: e, model: rt.config.model, providerName: rt.providerName });
            }
            return !ask;
          },
          // Another page can show the words while this chapter is being sent. Once the question stands, the rest waits.
          hold: () => wishRef.current != null && !saidYes(workId),
        },
      );
      if (stoppedRef.current || markedRef.current) sessionRef.current.stop();
      awaitingSegmentsRef.current = true;
      sendTo(key, {
        cmd: 'init',
        target: rt.target,
        mode: prefsRef.current.mode,
        style: prefsRef.current.style,
        labels: {
          retry: t('translation_reader_retry'),
          declined: t('translation_reader_declined'),
          stale: t('translation_reader_stale'),
          // The text of the line above the translated chapter; the session's apply
          // commands say when it is shown (deps.credit). The page knows nothing of
          // providers.
          attribution: t('translation_attribution_google'),
        },
      });
    } catch (e) {
      // A newer start, a switch-off or another chapter has taken over.
      if (!current()) return;
      // The session must match the settings or not run (see !rt above). A failed start
      // thus leaves no session, which is what makes coming back start again.
      stopSession();
      setStartError(adviceLine(e, t));
    }
  }, [workDAO, workId, workTitle, chapterID, firstChapterID, lastChapterID, sendTo, stopSession, mustAsk, askWish, t]);

  // Per-work switch and display preferences. Unreadable preferences leave the defaults
  // and translation off.
  useEffect(() => {
    let alive = true;
    const turns = turnsRef.current;
    chosenRef.current = {};
    loadReaderPrefs()
      .then(prefs => {
        if (!alive) return;
        const now = { ...prefs, ...chosenRef.current };
        prefsRef.current = { mode: now.mode, style: now.style, costThreshold: now.costThreshold };
        setMode(now.mode);
        setStyle(now.style);
        followSwitchOff();
        // Turned while this was read: that is newer, and has started what there is to start.
        if (turns !== turnsRef.current) return;
        const here = shownIn.get(navigation);
        // It can be known only since the app was started: from incognito mode, or as storing it failed.
        const on =
          !switchedOff(workId) &&
          (here?.workId === workId ? here.on : switchedTo(workId) ?? prefs.works[String(workId)] === true);
        show(on);
        if (on && readyKeyRef.current === keyRef.current) start();
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workId, navigation, start, show, followSwitchOff]);

  // A new chapter: the old session stops, and a start still waiting gives up; the new
  // page reports ready.
  useEffect(
    () => () => {
      startGenRef.current += 1;
      stopSession();
      stoppedRef.current = false;
      switchedOnRef.current = false;
    },
    [chapterKey, stopSession],
  );

  const onPageReady = useCallback(() => {
    readyKeyRef.current = keyRef.current;
    followSwitchOff();
    if (enabledRef.current) start();
  }, [start, followSwitchOff]);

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
          askFor('retry', data.seg);
          break;
        case 'tr:stale':
          askFor('retranslate', data.seg);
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
    [askFor],
  );

  const setOn = useCallback(
    async on => {
      turnsRef.current += 1;
      noteSwitch(workId, on);
      // A start still waiting gives up, even if the switch is back on before it resumes.
      if (!on) startGenRef.current += 1;
      show(on);
      if (on) setDismissed(null);
      // In incognito mode the number of the work must not stay behind.
      unstoredRef.current = incognitoRef.current == null ? { workId, on } : null;
      if (incognitoRef.current === false) await storeSwitch(workId, on);
      // Switched again while the preference was saved: the later call decides.
      if (enabledRef.current !== on) return;
      if (on) {
        stopSession();
        stoppedRef.current = false;
        switchedOnRef.current = true;
        if (readyKeyRef.current === keyRef.current) start();
      } else {
        endTranslation();
      }
    },
    [workId, show, start, stopSession, endTranslation],
  );

  const onButtonPress = useCallback(async () => {
    if (!enabled) {
      // Unreadable settings turn translation on anyway; start() then shows why it
      // cannot run, with a way to the settings.
      const settings = await loadTranslationSettings().catch(() => null);
      if (settings && !settings.activeId) {
        navigation.navigate('TranslationSetup');
        return;
      }
    }
    setOn(!enabled);
  }, [enabled, navigation, setOn]);

  // `chosen` is { mode } or { style }. Only that is stored, as the other one can be unknown here yet.
  const choose = useCallback(
    async chosen => {
      chosenRef.current = { ...chosenRef.current, ...chosen };
      prefsRef.current = { ...prefsRef.current, ...chosen };
      const { mode: nextMode, style: nextStyle } = prefsRef.current;
      setMode(nextMode);
      setStyle(nextStyle);
      send({ cmd: 'mode', mode: nextMode, style: nextStyle });
      // The page has changed already; a storage failure only loses the saved choice.
      await updateReaderPrefs(p => Object.assign(p, chosen)).catch(() => {});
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

  // A glossary changed here or on the glossary screens applies to what is sent next.
  const reloadGlossary = useCallback(async () => {
    if (!sessionRef.current) return;
    const glossary = await loadGlossary(workId, tagsRef.current);
    glossaryRef.current = glossary;
    sessionRef.current?.setGlossary(glossary);
  }, [workId]);

  // Back from the settings, setup or glossary screens (the reader stays mounted under
  // them, so nothing else would act before the next chapter). The session is rebuilt
  // when the last start failed or found no configuration, or when the active
  // configuration or target language changed since it was made.
  const onFocus = useCallback(async () => {
    followSwitchOff();
    if (!enabledRef.current || readyKeyRef.current !== keyRef.current) return;
    const session = sessionRef.current;
    if (!session) {
      start();
      return;
    }
    let signature = sessionSignatureRef.current;
    try {
      const settings = await loadTranslationSettings();
      signature = settingsSignature(settings.configs.find(c => c.id === settings.activeId), settings.target);
    } catch {
      // Unreadable settings: keep the session, which start() could not replace anyway.
    }
    if (session !== sessionRef.current) return;
    if (signature !== sessionSignatureRef.current) {
      start();
      return;
    }
    await reloadGlossary();
    // A halting error (wrong key, no balance, quota) waits for the reader to act, and
    // the overlay offers only the settings. Same configuration: the key is read per
    // request, so retry here. resume() also lifts the stop on the provider's shared
    // queue, which a new session from start() would be refused by.
    if (session !== sessionRef.current) return;
    // First what waits for a yes that another page has got: a resume() can be in it, and a second one would go
    // on with a stopped chapter.
    if (wishRef.current && saidYes(workId)) goOn();
    if (session.progress().error) resume();
  }, [start, followSwitchOff, reloadGlossary, resume, goOn, workId]);

  useFocusEffect(
    useCallback(() => {
      onFocus();
    }, [onFocus]),
  );

  const openAddName = useCallback(() => {
    const texts = sessionRef.current?.texts(sheetSeg);
    setSheetSeg(null);
    const known = (glossaryRef.current?.entries ?? []).map(e => e.source);
    const candidates = texts ? nameCandidates(texts.source, known) : [];
    setAddName({ candidates, source: candidates[0] ?? '', target: '', kind: 'name' });
  }, [sheetSeg]);

  const saveName = useCallback(async () => {
    const entry = addName;
    const source = entry?.source.trim() ?? '';
    const target = entry?.kind === 'keep' ? source : entry?.target.trim() ?? '';
    // The sheet stays open until the save is done; a second tap must not add the
    // entry, or the work's glossary, twice.
    if (!source || !target || savingRef.current) return;
    savingRef.current = true;
    try {
      const store = await glossaryStore();
      const own = (await store.listGlossaries()).find(
        g => g.scope === 'work' && g.scopeKey === String(workId) && g.sourceUrl == null,
      );
      const id =
        own?.id ??
        (await store.createGlossary({
          name: String(workTitle || t('glossary_default_name')),
          scope: 'work',
          scopeKey: String(workId),
        }));
      // Of two entries for a name the first counts: a second one would change nothing.
      const [first] = (own ? await store.listEntries(id) : [])
        .filter(e => e.source === source || (!e.caseSensitive && e.source.toLowerCase() === source.toLowerCase()))
        .sort((a, b) => a.id - b.id);
      if (first) await store.updateEntry(first.id, { ...first, target, kind: entry.kind });
      else await store.addEntry(id, { source, target, kind: entry.kind, caseSensitive: true });
      setAddName(null);
      await reloadGlossary();
      Toast.show({ type: 'success', text1: t('glossary_reader_added', { source }) });
    } catch {
      Toast.show({ type: 'error', text1: t('glossary_save_failed') });
    } finally {
      savingRef.current = false;
    }
  }, [addName, reloadGlossary, t, workId, workTitle]);

  const openMenu = () => {
    sheetOpenedAtRef.current = Date.now();
    // The reader of a tablet shows `menu` in a panel of its own.
    if (onOpenMenu) onOpenMenu();
    else setMenuOpen(true);
  };
  const menuId = useSecondaryClick(openMenu);
  const button = (
    <TouchableOpacity
      nativeID={menuId}
      onPress={onButtonPress}
      onLongPress={openMenu}
      style={styles.topButton}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="button"
      accessibilityLabel={t('translation_reader_button')}
      accessibilityState={{ selected: enabled }}
      accessibilityActions={[{ name: 'menu', label: t('translation_reader_menu_open') }]}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'menu') openMenu();
      }}
    >
      <Icon name="translate" size={22} color={enabled ? theme.primaryColor : theme.iconColor} />
    </TouchableOpacity>
  );

  let line = null;
  if (enabled && startError) {
    line = { text: startError, action: 'settings' };
  } else if (enabled && progress && progress.total > 0) {
    if (wish && (wish.byHand || progress.approval)) {
      line = { text: t('translation_wish_ask', { words: wish.words }), notes: [], action: 'approve', wish: true };
    } else if (progress.error) {
      line = {
        text: adviceLine(progress.error, t),
        // Too many requests: only waiting helps, and then going on.
        action: progress.error.kind === 'rate_limit' ? 'resume' : 'settings',
      };
    } else if (progress.approval) {
      line = estimate
        ? { ...estimateLines(estimate, t), action: 'approve' }
        : { text: t('translation_ask_language'), action: 'settings' };
    } else if (progress.running) {
      line = { text: t('translation_reader_progress', { done: progress.done, total: progress.total }), action: 'stop' };
    } else if (progress.stopped && progress.done < progress.total) {
      line = { text: t('translation_reader_stopped', { done: progress.done, total: progress.total }), action: 'resume' };
    } else if (progress.failed > 0) {
      line = { text: t('translation_reader_failed', { count: progress.failed }), action: 'retry' };
    }
  }

  // On a tablet the reader can put away what only informs; anything new shows again.
  const dismissible = IS_TABLET && line != null && ['settings', 'resume', 'retry'].includes(line.action);
  const lineText = line?.text ?? null;
  useEffect(() => {
    if (dismissed != null && lineText !== dismissed) setDismissed(null);
  }, [lineText, dismissed]);
  if (dismissible && dismissed === line.text) line = null;
  useReadOut(line?.action === 'approve' ? line.text : null);

  const settled = () => Date.now() - sheetOpenedAtRef.current >= SHEET_GUARD_MS;
  const translateAnyway = () => {
    if (!settled()) return;
    // The question about the cost can come in the place of this one.
    sheetOpenedAtRef.current = Date.now();
    sayYes(workId, incognitoRef.current === false);
    goOn();
  };
  const translate = () => {
    if (!settled()) return;
    if (mustAsk()) askWish(false);
    else sessionRef.current?.approve();
  };
  const sheet = (visible, onClose, children) => (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
        onAccessibilityEscape={onClose}
      >
        {/* Beside the card, not around it: on Android a card that takes touches does not scroll. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => settled() && onClose()}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={[styles.sheet, bottomSheet, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={{ paddingLeft: dialogInsets.left, paddingRight: dialogInsets.right }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
  // `selected`: true or false for one of several choices, null for an action.
  const item = (label, onPress, selected = null) => (
    <TouchableOpacity
      key={label}
      style={styles.item}
      onPress={() => settled() && onPress()}
      accessibilityRole={selected == null ? 'button' : 'radio'}
      accessibilityState={selected == null ? undefined : { checked: selected }}
    >
      <Text style={[styles.itemText, { color: selected ? theme.primaryColor : theme.textColor }]}>{label}</Text>
      {selected ? <Icon name="check" size={20} color={theme.primaryColor} /> : null}
    </TouchableOpacity>
  );

  // The panel of a tablet stays open: a second tap would send the work again, and over the
  // text it would hide the question about the cost.
  const act = action => () => {
    if (onOpenMenu) sheetOpenedAtRef.current = Date.now();
    setMenuOpen(false);
    onMenuAction?.();
    action();
  };
  const busy = !!onOpenMenu && !!(progress?.running || progress?.approval);

  const menu = (
    <>
      {MODES.map(m => item(t(`translation_reader_mode_${m}`), () => choose({ mode: m }), mode === m))}
      <Text style={[styles.sheetSub, { color: theme.secondaryTextColor }]} accessibilityRole="header">{t('translation_reader_style_title')}</Text>
      {STYLES.map(s => item(t(`translation_reader_style_${s}`), () => choose({ style: s }), style === s))}
      <View style={[styles.rule, { backgroundColor: theme.borderColor }]} />
      {enabled && !busy && progress?.stale
        ? item(t('translation_reader_update_stale', { n: progress.stale }), act(() => sessionRef.current?.retranslateStale()))
        : null}
      {enabled && !busy
        ? item(t('translation_reader_retranslate_chapter'), act(() => sessionRef.current?.retranslateChapter()))
        : null}
      {item(enabled ? t('translation_reader_turn_off') : t('translation_reader_turn_on'), act(() => onButtonPress()))}
      {item(t('glossary_title'), async () => {
        setMenuOpen(false);
        // start() reads the tags, but it has not run while translation is off; the
        // glossary screen suggests a fandom from them on import.
        if (!tagsRef.current.length) {
          tagsRef.current = await workContext(workDAO, workId, workTitle).then(w => w.tags, () => []);
        }
        navigation.navigate('GlossaryList', { workId: String(workId), workTitle, tags: tagsRef.current });
      })}
      {item(t('translation_reader_settings'), () => {
        setMenuOpen(false);
        navigation.navigate('TranslationSettings');
      })}
    </>
  );

  const overlay = (
    <>
      {line && line.action === 'approve' ? (
        <View
          style={[styles.line, { bottom: lineBottom }, IS_TABLET && styles.lineTablet, styles.lineColumn, { maxHeight: lineRoom, backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}
          accessibilityLiveRegion="polite"
        >
          <ScrollView style={styles.estimate} bounces={false}>
            <Text style={[styles.estimateText, { color: theme.textColor }]}>{line.text}</Text>
            {line.notes.map(note => (
              <Text key={note} style={[styles.estimateNote, { color: theme.secondaryTextColor }]}>
                {note}
              </Text>
            ))}
          </ScrollView>
          <View style={styles.lineActions}>
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={line.wish ? () => setOn(false) : stop}>
              <Text style={[styles.lineAction, styles.lineActionInPair, { color: theme.secondaryTextColor }]}>{t(line.wish ? 'translation_wish_no' : 'translation_estimate_not_now')}</Text>
            </TouchableOpacity>
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={line.wish ? translateAnyway : translate}>
              <Text style={[styles.lineAction, styles.lineActionInPair, { color: theme.primaryColor }]}>{t(line.wish ? 'translation_wish_yes' : 'translation_estimate_translate')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : line ? (
        <View style={[styles.line, { bottom: lineBottom }, IS_TABLET && styles.lineTablet, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
          <Text style={[styles.lineText, { color: theme.textColor }]} numberOfLines={2}>
            {line.text}
          </Text>
          {line.action === 'stop' ? (
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={stop}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_stop')}</Text>
            </TouchableOpacity>
          ) : null}
          {line.action === 'resume' ? (
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={resume}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_resume')}</Text>
            </TouchableOpacity>
          ) : null}
          {line.action === 'retry' ? (
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={() => sessionRef.current?.retryFailed()}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_retry')}</Text>
            </TouchableOpacity>
          ) : null}
          {line.action === 'settings' ? (
            <TouchableOpacity hitSlop={ACTION_HIT_SLOP} accessibilityRole="button" onPress={() => navigation.navigate('TranslationSettings')}>
              <Text style={[styles.lineAction, { color: theme.primaryColor }]}>{t('translation_reader_settings')}</Text>
            </TouchableOpacity>
          ) : null}
          {dismissible ? (
            <TouchableOpacity
              hitSlop={ACTION_HIT_SLOP}
              style={styles.lineClose}
              accessibilityRole="button"
              accessibilityLabel={t('general_close')}
              onPress={() => setDismissed(line.text)}
            >
              <Icon name="close" size={20} color={theme.iconColor} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {sheet(menuOpen, () => setMenuOpen(false), (
        <>
          <Text style={[styles.sheetTitle, { color: theme.textColor }]} accessibilityRole="header">{t('translation_reader_menu_title')}</Text>
          {menu}
        </>
      ))}

      {sheet(sheetSeg != null, () => setSheetSeg(null), (
        <>
          {item(t('translation_reader_para_retranslate'), () => {
            askFor('retranslate', sheetSeg);
            setSheetSeg(null);
          })}
          {sheetSeg != null && sessionRef.current?.texts(sheetSeg)?.translation
            ? item(t('translation_reader_copy_translation'), () => copy('translation'))
            : null}
          {item(t('translation_reader_copy_original'), () => copy('source'))}
          {item(t('glossary_reader_add'), openAddName)}
          {mode === 'translation'
            ? item(t('translation_reader_show_original'), () => {
                send({ cmd: 'toggleOriginal', seg: sheetSeg });
                setSheetSeg(null);
              })
            : null}
        </>
      ))}

      {sheet(addName != null, () => setAddName(null), (
        <>
          <Text style={[styles.sheetTitle, { color: theme.textColor }]} accessibilityRole="header">{t('glossary_reader_add')}</Text>
          {addName?.candidates.length ? (
            <View style={styles.chips}>
              {addName.candidates.map(c => (
                <TouchableOpacity
                  key={c}
                  style={[styles.chip, { borderColor: c === addName.source ? theme.primaryColor : theme.borderColor }]}
                  onPress={() => setAddName(a => ({ ...a, source: c }))}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: c === addName.source }}
                >
                  <Text style={{ color: c === addName.source ? theme.primaryColor : theme.textColor }}>{c}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <TextInput
            style={[styles.input, { backgroundColor: theme.inputBackground, color: theme.textColor, borderColor: theme.borderColor }]}
            value={addName?.source ?? ''}
            onChangeText={source => setAddName(a => ({ ...a, source }))}
            placeholder={t('glossary_entry_source')}
            placeholderTextColor={theme.placeholderColor}
            accessibilityLabel={t('glossary_entry_source')}
            autoCorrect={false}
          />
          {addName?.kind !== 'keep' ? (
            <TextInput
              style={[styles.input, { backgroundColor: theme.inputBackground, color: theme.textColor, borderColor: theme.borderColor }]}
              value={addName?.target ?? ''}
              onChangeText={target => setAddName(a => ({ ...a, target }))}
              placeholder={t('glossary_entry_target')}
              placeholderTextColor={theme.placeholderColor}
              accessibilityLabel={t('glossary_entry_target')}
            />
          ) : null}
          {item(t('glossary_kind_name'), () => setAddName(a => ({ ...a, kind: 'name' })), addName?.kind === 'name')}
          {item(t('glossary_kind_keep'), () => setAddName(a => ({ ...a, kind: 'keep' })), addName?.kind === 'keep')}
          <View style={[styles.rule, { backgroundColor: theme.borderColor }]} />
          {item(t('glossary_reader_save'), saveName)}
          <Text style={[styles.estimateNote, styles.sheetNote, { color: theme.secondaryTextColor }]}>{t('glossary_reader_note')}</Text>
        </>
      ))}

      {sheet(declinedSeg != null, () => setDeclinedSeg(null), (
        <>
          <Text style={[styles.sheetBody, { color: theme.textColor }]}>{t('translation_reader_declined_hint')}</Text>
          {item(t('translation_reader_retry'), () => {
            askFor('retry', declinedSeg);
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

  // For the menu bar of a Mac (utils/macMenu.js).
  const keys = [
    {
      input: 't',
      command: true,
      title: t(enabled ? 'translation_reader_turn_off' : 'translation_reader_turn_on'),
      run: onButtonPress,
    },
    { input: 't', command: true, shift: true, title: t('translation_reader_menu_open'), run: openMenu },
  ];

  return { script: TRANSLATION_SCRIPT_BODY, onMessage, onPageReady, button, menu, overlay, keys };
}

const styles = StyleSheet.create({
  topButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  line: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.inset,
    borderWidth: hairline,
  },
  // Centred. A left and a right edge would win over the greatest width and hold it on the left.
  estimate: { alignSelf: 'stretch', flexGrow: 0, flexShrink: 1 },
  lineTablet: { ...bottomSheet, left: 'auto', right: 'auto', width: '92%' },
  lineText: { flex: 1, fontSize: 14 },
  lineAction: { fontSize: 14, fontWeight: '600', marginLeft: 12 },
  lineClose: { marginLeft: 16 },
  lineColumn: { flexDirection: 'column', alignItems: 'stretch' },
  estimateText: { fontSize: 14, lineHeight: 20 },
  estimateNote: { fontSize: 13, lineHeight: 18, marginTop: 4 },
  // The gap stays wider than both hit slops together, so declining never lands on the
  // action that spends money.
  lineActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    marginTop: 8,
    columnGap: 24,
    rowGap: 28,
  },
  lineActionInPair: { marginLeft: 0 },
  backdrop: { flex: 1, backgroundColor: backdropColor, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: radius.surface,
    borderTopRightRadius: radius.surface,
    borderWidth: hairline,
    paddingVertical: 12,
    paddingBottom: 32,
    ...dialogShadow,
  },
  sheetScroll: { flexGrow: 0 },
  sheetTitle: { fontSize: 18, fontWeight: '600', paddingHorizontal: 20, paddingVertical: 8 },
  sheetSub: { fontSize: 13, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  sheetBody: { fontSize: 15, paddingHorizontal: 20, paddingVertical: 10, lineHeight: 21 },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 13 },
  itemText: { fontSize: 16 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  sheetNote: { paddingHorizontal: 20, paddingBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 20, paddingBottom: 4 },
  chip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, marginRight: 6, marginBottom: 6 },
  input: { borderWidth: hairline, borderRadius: radius.controlInner, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, marginHorizontal: 20, marginTop: 8 },
});
