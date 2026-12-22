// Titles and summaries of works in AO3 lists (search results, browse, bookmarks and
// the other work lists): a hook that asks for a card's title, and its summary while
// the summary is shown, and the text that shows a translation with the original.
// Off until the reader turns on "Translate search results"; then the tag translator's
// machinery (main/translation/tags/translator.ts, with resultKind) decides what is
// sent: one request for the cards a screen shows at once, a cache in translations.db
// so a work met again costs nothing, and nothing sent for a card no longer shown.
//
// The provider is the one the reader picked for this (readerPrefs.resultsConfigId), or
// the one used for reading. A paid provider is not asked once this month's spending in
// its currency has reached the reader's monthly budget. Works already in Chinese are
// never sent, and engines that read only English get only English works.
//
// A work's own page follows the same setting for its title, summary and chapter titles.
// There the reader can also ask by hand ("Translate this screen"), which works with the
// setting off: `asked` below. The provider, budget and language rules stay the same.
//
// Taps, links and AO3 searches keep using the original text. Nothing here logs.

import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { activeRuntime, forgetRuntime, runtimeFor } from '../../translation/runtime';
import { translationCache } from '../../translation/cacheDb';
import { loadTranslationSettings } from '../../translation/configStore';
import { loadReaderPrefs } from '../../translation/readerPrefs';
import { usageTotals } from '../../translation/cache';
import { pricingFor } from '../../translation/pricing';
import { budgetWarning, monthRanges, usageRows } from '../../translation/usage';
import { createTagTranslator, readsOnlyEnglish, resultKind } from '../../translation/tags/translator';
import { providerNeedsGoogleAttribution } from '../../translation/attribution';
import { showsResult, workLanguage } from '../../translation/resultLanguage';
import { joinComment, splitComment } from '../../translation/commentText';

export { showsResult, workLanguage };

// By field, and `${field}:asked` for what the reader asked for by hand.
const translators = {};

// The budget is checked at most this often: one usage query per screenful of cards.
// A changed budget or provider is checked at once.
const BUDGET_CHECK_MS = 60_000;
let budgetCheck = { at: 0, key: '', over: null };

async function overBudget(rt, prefs) {
  const pricing = pricingFor(rt.providerId, rt.config.model);
  const currency = pricing?.price?.currency;
  if (!pricing || pricing.free || !currency) return false;
  const limit = prefs.monthlyBudget?.[currency] ?? 0;
  if (!(limit > 0)) return false; // no budget set
  const key = `${rt.providerId}|${currency}|${limit}`;
  const now = Date.now();
  // Cards that mount together share one query.
  if (budgetCheck.key === key && now - budgetCheck.at < BUDGET_CHECK_MS) return budgetCheck.over;
  const over = (async () => {
    const [month] = monthRanges(new Date(now), 1);
    const db = await translationCache();
    const spent = usageRows(await usageTotals(db, { since: month.since })).totals;
    // Any further cost at all would cross it.
    return budgetWarning({ cost: 1e-9, currency }, spent, prefs.monthlyBudget) != null;
  })();
  budgetCheck = { at: now, key, over };
  over.catch(() => {
    if (budgetCheck.over === over) budgetCheck = { at: 0, key: '', over: null };
  });
  return over;
}

async function resultsContext() {
  const prefs = await loadReaderPrefs();
  let rt = null;
  try {
    // A chosen configuration that no longer exists (deleted, or not restored with a
    // backup) is not replaced by the one used for reading: the reader may have picked
    // it to keep these texts on the phone, or to pay nothing. Stored translations
    // still show.
    rt = prefs.resultsConfigId ? await runtimeFor(prefs.resultsConfigId) : await activeRuntime();
  } catch {
    rt = null; // a configuration that cannot be used: no provider
  }
  if (rt) {
    let over = true;
    try {
      over = await overBudget(rt, prefs);
    } catch {
      over = true; // spending that cannot be read is not spent blindly
    }
    return {
      target: rt.target,
      overBudget: over,
      configId: rt.config.id,
      provider: over
        ? null
        : {
            adapter: rt.adapter,
            scheduler: rt.scheduler,
            limits: rt.limits,
            providerId: rt.providerId,
            instructions: rt.config.instructions,
          },
    };
  }
  const settings = await loadTranslationSettings();
  return { target: settings.target, provider: null };
}

// The app's translator for one field, shared by every card so that a text two screens
// ask for at once is sent once. `asked`: for a text the reader asked for by hand,
// whatever the setting says. Both use the same stored translations.
export function resultTranslator(field, asked = false) {
  const key = asked ? `${field}:asked` : field;
  if (!translators[key]) {
    translators[key] = createTagTranslator({
      kind: resultKind(field),
      enabled: async () => {
        if (asked) return true;
        const prefs = await loadReaderPrefs();
        if (prefs.translateResults !== true) return false;
        return field === 'title' || prefs.resultsScope === 'titles_summaries';
      },
      context: resultsContext,
      db: () => translationCache(),
      fixed: () => null,
    });
  }
  return translators[key];
}

// Before texts are asked for by hand: null when they can be sent, or why not:
// 'provider' (none set up), 'budget' (this month's is spent) or 'language' (the engine
// reads only English). A queue stopped by an earlier error starts afresh, and texts
// that failed earlier are asked for again.
export async function prepareAsked(lang) {
  const context = await resultsContext();
  if (!context.provider) return context.overBudget ? 'budget' : 'provider';
  if (lang !== 'en' && readsOnlyEnglish(context.provider.adapter.kind)) return 'language';
  if (context.provider.scheduler.state().status === 'stopped') forgetRuntime(context.configId);
  for (const key of Object.keys(translators)) if (key.endsWith(':asked')) translators[key].retryFailed();
  return null;
}

// The language key that says why prepareAsked refused.
export const ASKED_PROBLEM_KEYS = {
  provider: 'whole_work_no_provider',
  budget: 'translation_ask_budget',
  language: 'translation_ask_language',
};

// After the reader deletes stored translations, titles and summaries read earlier are
// not shown again.
export function forgetResultTranslations() {
  for (const translator of Object.values(translators)) translator.forget();
}

// What arrived for each field, with the text it translates: a card given another work
// never shows the last one's translation.
const NONE = { title: null, summary: null };

// The translations of a listed work's title (unless `title` is false) and of its
// summary while `summary` is true (the summary is on screen), and which providers made
// them. Null until they arrive, and while the setting is off; a work already in Chinese
// is never sent. `asked`: the reader asked for them by hand, whatever the setting says;
// `failed` is then true once one of them could not be translated. A new number in
// `asked`, or another `revision` (of the settings they depend on), asks again.
export function useResultTranslation(
  work,
  { title: wantTitle = true, summary = false, asked = 0, revision = '' } = {},
) {
  const [state, setState] = useState(NONE);
  const [failed, setFailed] = useState(false);
  const title = wantTitle && typeof work?.title === 'string' ? work.title : '';
  const description = summary && typeof work?.description === 'string' ? work.description : '';
  const lang = workLanguage(work);
  const chinese = lang === 'zh'; // never asked for

  useEffect(() => {
    setFailed(false);
    if (chinese || (!title && !description)) return undefined;
    let live = true;
    // Aborted when the card is no longer shown: what no other card waits for is then
    // not sent.
    const shown = new AbortController();
    const ask = (field, text) => {
      if (!text.trim()) return;
      resultTranslator(field, asked > 0)
        .translate({ tags: [text], signal: shown.signal, sourceLanguage: lang }, (map, sources) => {
          if (!live || !map.has(text)) return;
          const got = { src: text, revision, text: map.get(text), by: sources.madeBy.get(text) ?? null };
          setState(prev => ({ ...prev, [field]: got }));
        })
        .then(map => {
          if (live && asked && !map.has(text)) setFailed(true);
        })
        .catch(() => {
          if (live && asked) setFailed(true);
        });
    };
    ask('title', title);
    ask('summary', description);
    return () => {
      live = false;
      shown.abort();
    };
  }, [title, description, lang, chinese, asked, revision]);

  const pick = (field, text) => (!chinese && text && state[field]?.src === text && state[field].revision === revision ? state[field] : null);
  const t = pick('title', title);
  const d = pick('summary', description);
  return { title: t?.text ?? null, summary: d?.text ?? null, madeBy: [t?.by, d?.by].filter(Boolean), failed };
}

// Translates one comment, asked for by hand. Resolves with { text, madeBy }, or
// { problem }: a language key that says why there is no translation.
export async function translateComment(text, lang, signal) {
  const failed = { problem: 'translation_ask_failed' };
  try {
    const { parts, joins } = splitComment(text);
    const translator = resultTranslator('comment', true);
    const why = await prepareAsked(lang);
    let sources = new Map();
    // Asked even when nothing can be sent: it may be stored from before.
    const map = await translator.translate({ tags: parts, signal, sourceLanguage: lang }, (_map, s) => {
      sources = s.madeBy;
    });
    if (!parts.every(p => map.has(p))) return why ? { problem: ASKED_PROBLEM_KEYS[why] } : failed;
    await Promise.resolve(); // the last update, with its sources, comes first
    return {
      text: joinComment(parts.map(p => map.get(p)), joins),
      madeBy: [...new Set(parts.map(p => sources.get(p)).filter(Boolean))],
    };
  } catch {
    return failed;
  }
}

// A title: its translation with the original after it in smaller, fainter text, or
// just the original.
export function ResultTitle({ original, translation, style, numberOfLines, accessibilityRole }) {
  if (!showsResult(original, translation)) {
    return (
      <Text style={style} numberOfLines={numberOfLines} accessibilityRole={accessibilityRole}>
        {original}
      </Text>
    );
  }
  const size = StyleSheet.flatten(style)?.fontSize ?? 16;
  return (
    <Text
      style={style}
      numberOfLines={numberOfLines}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={`${translation}, ${original}`}
    >
      {translation}
      <Text style={[local.original, { fontSize: Math.max(10, Math.round(size * 0.75)) }]}>{` ${original}`}</Text>
    </Text>
  );
}

// "Translated by Google" under a card any of whose translations ML Kit made
// (attribution.ts). `madeBy`: one provider id or a list of them.
export function ResultAttribution({ madeBy, style }) {
  const { t } = useTranslation();
  const ids = Array.isArray(madeBy) ? madeBy : [madeBy];
  if (!ids.some(id => providerNeedsGoogleAttribution(id, Platform.OS))) return null;
  return <Text style={[local.attribution, style]}>{t('translation_attribution_google')}</Text>;
}

const local = StyleSheet.create({
  original: { opacity: 0.7, fontWeight: 'normal' },
  attribution: { fontSize: 11, opacity: 0.7, marginTop: 4 },
});
