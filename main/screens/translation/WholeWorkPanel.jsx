// Whole-work translation on the work page (translation design 6.5): the start dialog
// with the estimate and the monthly budget check, the progress strip with Pause,
// Resume and Stop, and which chapters already have a translation. Where the author does
// not want the work translated, the dialog shows their words and Start is the answer to
// them; a job that meets them only later stops, and the strip asks.

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Modal from '../../components/common/AppModal';
import { useDialogInsets } from '../../utils/dialogInsets';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { AppContext } from '../../app';
import { column, IS_ANDROID_TABLET } from '../../utils/tablet';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';
import { translationCache } from '../../translation/cacheDb';
import { recentOutputRatios, translatedChapters, usageTotals } from '../../translation/cache';
import { activeRuntime } from '../../translation/runtime';
import { loadTranslationSettings } from '../../translation/configStore';
import { pricingFor } from '../../translation/pricing';
import { batchOverheadTokens, calibratedOutputRatio, estimateWorkJob, formatMoney } from '../../translation/estimate';
import { allowanceNeed } from '../../translation/allowance';
import { loadReaderPrefs } from '../../translation/readerPrefs';
import { sayYes } from '../../translation/wishAnswers';
import { presetName } from '../../translation/presetText';
import { budgetWarning, monthRanges, usageRows } from '../../translation/usage';
import { adviceFor } from '../../translation/setup';
import { cannotRead } from '../../translation/tags/translator';
import { TranslationError } from '../../translation/providers/types';
import { estimateLines } from './estimateText';
import { allowanceLines, readAllowance } from './allowanceText';
import { wholeWorkJobs, wishBefore } from './wholeWorkJobs';
import { workContext } from './glossaryShared';
import { useReadOut } from './useReadOut';

// The question about the author's wish comes in the place of a button: a second tap on that one is no answer.
const TAP_GUARD_MS = 400;

// The on-device provider is called "On this phone" in the list of providers.
const nameOf = ({ config, providerName }, t) =>
  IS_ANDROID_TABLET ? presetName({ id: config.presetId, name: providerName }, t) : providerName;

// AO3 shows "12,345"; CO3 may keep a number or the text.
export function parseWords(words) {
  const n = Number(String(words ?? '').replace(/[^\d]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

const OWN_REASONS = {
  fetch: 'whole_work_reason_fetch',
  provider: 'whole_work_reason_provider',
  changed: 'whole_work_reason_changed',
  language: 'translation_ask_language',
  failed: 'whole_work_reason_failed',
  segments: 'whole_work_reason_segments',
  region: 'translation_advice_region',
};

function reasonText(error, t) {
  // For 'wish' the strip asks; without a question there has been a yes since.
  if (!error || error === 'wish') return '';
  if (OWN_REASONS[error]) return t(OWN_REASONS[error]);
  return t(adviceFor(new TranslationError(error)).key);
}

function costText(totals, t) {
  if (!totals?.length) return '';
  return t('whole_work_cost_so_far', { cost: totals.map(x => formatMoney(x.cost, x.currency)).join(' + ') });
}

// The job of this work for the reader's current target, the chapters that have a
// translation, and the cost of this job so far. Follows the controller's events;
// `reload` (stable) reads the target and the job again, as on focus.
export function useWholeWork(workId) {
  const [target, setTarget] = useState(null);
  const [job, setJob] = useState(null);
  const [translated, setTranslated] = useState(() => new Set());
  const [cost, setCost] = useState([]);
  const targetRef = useRef(null);
  const liveRef = useRef(true);

  const readExtras = useCallback(
    async (tgt, current) => {
      if (!workId || !tgt) return;
      try {
        const db = await translationCache();
        const have = await translatedChapters(db, workId, tgt);
        const totals = current
          ? usageRows(await usageTotals(db, { since: current.createdAt, workId: Number(workId) })).totals
          : [];
        if (!liveRef.current || targetRef.current !== tgt) return;
        // Keep the same objects when nothing changed, so the chapter list does not redraw.
        setTranslated(prev => (prev.size === have.size && [...have].every(id => prev.has(id)) ? prev : have));
        setCost(prev => (JSON.stringify(prev) === JSON.stringify(totals) ? prev : totals));
      } catch {
        // the marks and the cost are extras; the job itself is unaffected
      }
    },
    [workId],
  );

  const reload = useCallback(async () => {
    try {
      const { target: tgt } = await loadTranslationSettings();
      const current = await wholeWorkJobs.get(Number(workId), tgt);
      if (!liveRef.current) return;
      targetRef.current = tgt;
      setTarget(tgt);
      setJob(current);
      readExtras(tgt, current);
    } catch {
      // no translation set up: nothing to show
    }
  }, [workId, readExtras]);

  useEffect(() => {
    liveRef.current = true;
    const unsubscribe = wholeWorkJobs.subscribe(e => {
      if (!liveRef.current || String(e.workId) !== String(workId) || e.target !== targetRef.current) return;
      setJob(e.job);
      readExtras(e.target, e.job);
    });
    reload();
    return () => {
      liveRef.current = false;
      unsubscribe();
    };
  }, [workId, reload, readExtras]);

  return { target, job, translated, cost, reload };
}

export function WholeWorkStrip({ workId, state, theme, t }) {
  const { job, cost } = state;
  const app = useContext(AppContext);
  const workDAO = app?.workDAO;
  // The author's words that the job waits for an answer to: { words, since }.
  const [wish, setWish] = useState(null);
  const asks = job?.state === 'paused' && job.error === 'wish';
  useEffect(() => {
    if (!asks) {
      setWish(null);
      return undefined;
    }
    let live = true;
    (async () => {
      const { wish: said } = await workContext(workDAO, job.workId, '');
      const words = await wishBefore(job.workId, said, job.chapters, job.nextIndex);
      if (live && !words) setWish(null);
      else if (live) setWish(before => (before?.words === words ? before : { words, since: Date.now() }));
    })();
    return () => {
      live = false;
    };
  }, [asks, job, workDAO]);
  const question = asks ? wish : null;
  const asked = question ? t('translation_wish_ask', { words: question.words }) : null;
  useReadOut(asked);
  if (!job) return null;
  const total = job.chapters.length;
  const done = Math.min(job.nextIndex, total);
  const target = job.target;
  const pause = () => wholeWorkJobs.pause(job.workId, target).catch(() => undefined);
  const resume = () => wholeWorkJobs.resume(job.workId, target).catch(() => undefined);
  const stop = () => wholeWorkJobs.cancel(job.workId, target).catch(() => undefined);
  const translateAnyway = () => {
    if (Date.now() - question.since < TAP_GUARD_MS) return;
    sayYes(job.workId, app?.isIncognitoMode === false);
    resume();
  };
  const title =
    job.state === 'done'
      ? t('whole_work_done', { n: total })
      : job.state === 'paused'
        ? t('whole_work_paused', { done, total })
        : t('whole_work_running', { done, total });
  const reason = asked ?? (job.state === 'paused' ? reasonText(job.error, t) : '');
  const spent = costText(cost, t);
  const button = (label, onPress, primary) => (
    <TouchableOpacity onPress={onPress} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} accessibilityRole="button">
      <Text style={[styles.action, { color: primary ? theme.primaryColor : theme.secondaryTextColor }]}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View
      style={[styles.strip, { backgroundColor: theme.headerBackground, borderBottomColor: theme.borderColor }]}
      accessibilityLiveRegion="polite"
      testID={`whole-work-${workId}`}
    >
      <View style={[styles.stripRow, column, question && styles.stripAsks]}>
        <View style={question ? null : styles.stripText}>
          <View style={styles.titleRow}>
            {job.state === 'running' ? (
              <ActivityIndicator size="small" color={theme.primaryColor} style={styles.spinner} />
            ) : (
              <Icon
                name={job.state === 'done' ? 'check-circle' : 'pause-circle-outline'}
                size={18}
                color={job.state === 'done' ? theme.primaryColor : theme.secondaryTextColor}
                style={styles.spinner}
              />
            )}
            <Text style={[styles.title, { color: theme.textColor }]}>{title}</Text>
          </View>
          {reason ? <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{reason}</Text> : null}
          {spent ? <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{spent}</Text> : null}
        </View>
        <View style={[styles.actions, question && styles.actionsAsk]}>
          {job.state === 'running' ? button(t('whole_work_pause'), pause, true) : null}
          {question ? button(t('translation_wish_yes'), translateAnyway, true) : null}
          {job.state === 'paused' && !question ? button(t('whole_work_resume'), resume, true) : null}
          {job.state === 'done' ? button(t('whole_work_close'), stop, false) : button(t('whole_work_stop'), stop, false)}
        </View>
      </View>
    </View>
  );
}

export function WholeWorkDialog({ visible, onClose, workId, chapterIds, words, language, state, theme, t }) {
  // { rt, estimate, upperBound, chapters, done, total, warning, allowance, need, wish } | { none: true } | { error }
  const [info, setInfo] = useState(null);
  const [starting, setStarting] = useState(false);
  // The library's work store, the one the job reads (WholeWorkHost). Kept in a ref so a
  // new context value does not reload the estimate.
  const app = useContext(AppContext);
  const { top, bottom } = useDialogInsets();
  const workDAORef = useRef(null);
  workDAORef.current = app?.workDAO;

  useEffect(() => {
    if (!visible) {
      setInfo(null);
      return undefined;
    }
    let live = true;
    (async () => {
      try {
        const rt = await activeRuntime();
        if (!rt) {
          if (live) setInfo({ none: true });
          return;
        }
        // The work block the job's prompts will carry (wholeWorkJobs), so the per-batch
        // overhead counts this work's title and relationship tags.
        const { language: stored, wish: said, ...context } = await workContext(workDAORef.current, workId, '');
        if (cannotRead(rt.adapter.kind, stored ?? language)) {
          if (live) setInfo({ error: t('translation_ask_language') });
          return;
        }
        const db = await translationCache();
        const have = await translatedChapters(db, workId, rt.target);
        const done = chapterIds.filter(id => have.has(String(id))).length;
        const pricing = pricingFor(rt.providerId, rt.config.model);
        const outputRatio = await recentOutputRatios(db, rt.providerId, rt.config.model).then(calibratedOutputRatio, () => null);
        const work = estimateWorkJob({
          words: parseWords(words),
          chapters: chapterIds.length,
          done,
          pricing,
          limits: rt.limits,
          overheadTokens: batchOverheadTokens({ target: rt.target, work: context, instructions: rt.config.instructions }),
          outputRatio,
        });
        const prefs = await loadReaderPrefs();
        const [month] = monthRanges(new Date(), 1);
        const spent = usageRows(await usageTotals(db, { since: month.since, until: month.until })).totals;
        const e = work.estimate;
        const warning = budgetWarning(e.kind === 'priced' ? { cost: e.cost, currency: e.currency } : null, spent, prefs.monthlyBudget);
        // A free plan's allowance: what was used, and what the job needs of it when the
        // estimate says (design 10). Shown for any model of the preset, priced or not.
        const allowance = pricing?.preset?.free ? await readAllowance(db, pricing.preset) : null;
        const need = allowance ? allowanceNeed(allowance.unit, e, pricing?.model) : null;
        const wish = await wishBefore(workId, said, chapterIds);
        if (live) {
          setInfo({
            rt,
            estimate: e,
            upperBound: work.upperBound,
            chapters: work.chapters,
            done,
            total: chapterIds.length,
            warning,
            allowance,
            need,
            wish,
          });
        }
      } catch (err) {
        if (live) setInfo({ error: t(adviceFor(err).key) });
      }
    })();
    return () => {
      live = false;
    };
  }, [visible, workId, chapterIds, words, language, t]);

  const start = async () => {
    if (!info?.rt || starting) return;
    setStarting(true);
    try {
      if (info.wish) sayYes(workId, app?.isIncognitoMode === false);
      await wholeWorkJobs.start({
        workId: Number(workId),
        target: info.rt.target,
        providerId: info.rt.providerId,
        model: info.rt.config.model,
        chapters: chapterIds.map(String),
      });
      state.reload();
      onClose();
    } catch (err) {
      setInfo(i => ({ ...i, error: t(adviceFor(err).key) }));
    } finally {
      setStarting(false);
    }
  };

  let body = null;
  if (!info) {
    body = <ActivityIndicator color={theme.primaryColor} style={styles.loading} />;
  } else if (info.none) {
    body = <Text style={[styles.body, { color: theme.textColor }]}>{t('whole_work_no_provider')}</Text>;
  } else if (info.error && !info.rt) {
    // Not for this engine, or the estimate could not be read: there is nothing else to say.
    body = <Text style={[styles.body, { color: theme.textColor }]}>{info.error}</Text>;
  } else {
    const e = info.estimate;
    // For Start, the chapters without a translation; for Check again, an upper bound.
    const shown = info.chapters > 0 || info.upperBound;
    const allowance = info.allowance ? allowanceLines(t, info.allowance, info.need) : null;
    const lines = e
      ? e.kind === 'free'
        ? { text: t('whole_work_free', { provider: nameOf(info.rt, t) }), notes: [] }
        : estimateLines({ estimate: e, model: info.rt.config.model, providerName: info.rt.providerName }, t, t('whole_work_no_price'))
      : null;
    body = (
      <>
        {info.wish ? (
          <Text style={[styles.warn, { color: theme.textColor, borderColor: theme.borderColor }]}>
            {t('translation_wish_ask', { words: info.wish })}
          </Text>
        ) : null}
        <Text style={[styles.body, { color: theme.textColor }]}>
          {info.chapters > 0 ? t('whole_work_left', { n: info.chapters, total: info.total }) : t('whole_work_all_done')}
        </Text>
        {e?.kind === 'priced' && info.upperBound ? (
          <Text style={[styles.body, { color: theme.textColor }]}>{t('whole_work_upper_bound')}</Text>
        ) : null}
        {lines && shown ? <Text style={[styles.body, { color: theme.textColor }]}>{lines.text}</Text> : null}
        {lines && shown
          ? lines.notes.map(n => (
              <Text key={n} style={[styles.note, { color: theme.secondaryTextColor }]}>
                {n}
              </Text>
            ))
          : null}
        {e?.kind === 'priced' && info.chapters > 0 && info.done > 0 ? (
          // Chapters with any translation count as done, also when only partly translated.
          <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{t('whole_work_partly_done')}</Text>
        ) : null}
        {allowance && shown ? (
          <>
            <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{allowance.limit}</Text>
            {allowance.need ? <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{allowance.need}</Text> : null}
            <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{allowance.used}</Text>
            {allowance.over ? (
              <Text style={[styles.warn, { color: theme.textColor, borderColor: theme.borderColor }]}>{t('allowance_over')}</Text>
            ) : null}
          </>
        ) : null}
        {info.warning ? (
          <Text style={[styles.warn, { color: theme.textColor, borderColor: theme.borderColor }]}>
            {t('whole_work_budget', {
              after: formatMoney(info.warning.after, info.warning.currency),
              budget: formatMoney(info.warning.budget, info.warning.currency),
            })}
          </Text>
        ) : null}
        <Text style={[styles.note, { color: theme.secondaryTextColor }]}>{t('whole_work_note')}</Text>
        {info.error ? <Text style={[styles.note, { color: theme.textColor }]}>{info.error}</Text> : null}
      </>
    );
  }

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingTop: Math.max(24, top), paddingBottom: Math.max(24, bottom) }]} onAccessibilityEscape={onClose}>
        {/* Beside the card, not around it: on Android a card that takes touches does not scroll. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View style={[styles.dialog, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
          <Text style={[styles.dialogTitle, { color: theme.textColor }]} accessibilityRole="header">
            {t('whole_work_title')}
          </Text>
          <ScrollView style={styles.dialogScroll}>{body}</ScrollView>
          <View style={styles.dialogActions}>
            <TouchableOpacity onPress={onClose} style={styles.dialogButton} accessibilityRole="button">
              <Text style={[styles.action, { color: theme.secondaryTextColor }]}>{t('whole_work_cancel')}</Text>
            </TouchableOpacity>
            {info?.rt ? (
              <TouchableOpacity onPress={start} disabled={starting} style={styles.dialogButton} accessibilityRole="button">
                <Text style={[styles.action, { color: theme.primaryColor }]}>
                  {info.chapters > 0 ? t('whole_work_start') : t('whole_work_check')}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  strip: { borderBottomWidth: StyleSheet.hairlineWidth },
  stripRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  stripText: { flex: 1, paddingRight: 8 },
  // The author's words need the width: the buttons stand below them.
  stripAsks: { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
  // In large text these two are wider than a phone.
  actionsAsk: { flexWrap: 'wrap' },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  spinner: { marginRight: 8 },
  title: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  note: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 16 },
  action: { fontSize: 14, fontWeight: '600' },
  overlay: { flex: 1, backgroundColor: backdropColor, justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialogScroll: { flexGrow: 0 },
  dialog: { width: '100%', maxWidth: 480, flexShrink: 1, borderRadius: radius.surface, borderWidth: hairline, padding: 20, ...dialogShadow },
  dialogTitle: { fontSize: 18, fontWeight: '600', marginBottom: 12 },
  body: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  warn: { fontSize: 13, lineHeight: 19, marginVertical: 6, padding: 10, borderWidth: hairline, borderRadius: radius.inset },
  loading: { marginVertical: 16 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16, gap: 8 },
  dialogButton: { paddingVertical: 8, paddingHorizontal: 12 },
});
