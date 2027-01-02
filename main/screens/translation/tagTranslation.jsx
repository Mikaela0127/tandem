// AO3 tags on screen (translation design 11.1): a hook that asks for the tags a screen
// shows in one go, a label that shows a tag's translation followed by the original
// in small muted text, and the credit line some engines' terms ask for under a tag list
// (TagAttribution). Taps, links and filters keep using the original tag, so AO3
// search is unchanged. Off until the reader turns on "Translate tags" (decision D4);
// then the logic in main/translation/tags/translator.ts decides what is sent.
//
// Nothing here logs: tags and their translations stay on the device.

import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { activeRuntime } from '../../translation/runtime';
import { translationCache } from '../../translation/cacheDb';
import { loadTranslationSettings } from '../../translation/configStore';
import { loadReaderPrefs } from '../../translation/readerPrefs';
import { createTagTranslator } from '../../translation/tags/translator';
import { normalizeTag } from '../../translation/tags/resolve';
import { providerNeedsGoogleAttribution } from '../../translation/attribution';
import { loadGlossary } from './glossaryShared';

let translator = null;

// The tags providers declined (translator declinedStore), kept on the device: tag texts
// with provider ids and models, no translations.
const DECLINED_TAGS_KEY = 'TranslationDeclinedTags';

// The app's one tag translator, shared by every screen so that a tag asked for by two
// screens at once is sent once.
export function tagTranslator() {
  if (!translator) {
    translator = createTagTranslator({
      enabled: async () => (await loadReaderPrefs()).translateTags === true,
      context: async () => {
        let rt = null;
        try {
          rt = await activeRuntime();
        } catch {
          rt = null; // a configuration that cannot be used: no provider
        }
        if (rt) {
          return {
            target: rt.target,
            provider: {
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
      },
      db: () => translationCache(),
      // Ratings, warnings and categories in the translation language, from the
      // language files (not the app's own language).
      fixed: (key, target) => {
        const text = i18n.getFixedT(target)(key);
        return typeof text === 'string' && text !== key ? text : null;
      },
      declinedStore: {
        load: () => AsyncStorage.getItem(DECLINED_TAGS_KEY),
        save: text => AsyncStorage.setItem(DECLINED_TAGS_KEY, text),
      },
    });
  }
  return translator;
}

// After the reader deletes stored translations, tags read earlier are not shown again,
// and tags a provider declined may be asked for again. Their list is stored: it has to go too
// where no tag was asked for since the app started.
export function forgetTagTranslations() {
  return tagTranslator().forget();
}

// How many are on that list. Without a translation beside them they are still the reader's to delete.
export async function countDeclinedTags() {
  try {
    return JSON.parse(await AsyncStorage.getItem(DECLINED_TAGS_KEY))?.tags?.length ?? 0;
  } catch {
    return 0;
  }
}

const EMPTY = new Map();
// Where the entries of each map the hook returned came from (translator TagSources),
// kept beside the map so that the hook still returns a plain Map. Read by TagAttribution.
const SOURCES = new WeakMap();

function stringList(list) {
  return Array.isArray(list) ? list.filter(x => typeof x === 'string') : [];
}

// Translations of `tags` (fandom, relationship, character and additional tags) and of
// `vocabulary` (ratings, warnings, categories: language files only), as a Map from the
// text passed in to its translation. Empty while `enabled` is false or the setting is
// off; a tag shows its original until its translation arrives. `workId` brings in the
// work's own glossary as well as global and fandom ones. Another `revision` asks again: for a
// page that stays while the reader changes the settings, the provider or a glossary.
export function useTagTranslations(tags, { enabled = true, workId, vocabulary, revision } = {}) {
  const [translations, setTranslations] = useState(EMPTY);
  const tagsKey = JSON.stringify(stringList(tags));
  const vocabularyKey = JSON.stringify(stringList(vocabulary));
  const work = workId == null ? '' : String(workId);

  useEffect(() => {
    const list = JSON.parse(tagsKey);
    const vocab = JSON.parse(vocabularyKey);
    if (!enabled || (!list.length && !vocab.length)) {
      setTranslations(EMPTY);
      return undefined;
    }
    let live = true;
    let sources = null;
    // Aborted when the screen stops showing these tags: what no other screen waits for
    // is then not sent (translator TagRequest.signal).
    const shown = new AbortController();
    const update = map => {
      if (!live) return;
      if (sources) SOURCES.set(map, sources);
      setTranslations(map);
    };
    tagTranslator()
      .translate(
        {
          tags: list,
          vocabulary: vocab,
          glossary: async () => (await loadGlossary(work, list))?.entries,
          signal: shown.signal,
        },
        (map, next) => {
          sources = next;
          update(map);
        },
      )
      .then(update, () => {});
    return () => {
      live = false;
      shown.abort();
    };
  }, [enabled, tagsKey, vocabularyKey, work, revision]);

  return translations;
}

// Whether TagText shows `translation` for `tag` (it shows the original alone otherwise).
function showsTranslation(tag, translation) {
  return typeof translation === 'string' && translation.trim() !== '' && normalizeTag(translation) !== normalizeTag(tag);
}

// A tag's text: its translation with the original after it in smaller, fainter text of
// the same colour (readable on every chip background), or just the original.
export function TagText({ tag, translation, style, numberOfLines }) {
  if (!showsTranslation(tag, translation)) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {tag}
      </Text>
    );
  }
  const size = StyleSheet.flatten(style)?.fontSize ?? 14;
  return (
    <Text style={style} numberOfLines={numberOfLines} accessibilityLabel={`${translation}, ${tag}`}>
      {translation}
      <Text style={[local.original, { fontSize: Math.max(9, Math.round(size * 0.8)) }]}>{` ${tag}`}</Text>
    </Text>
  );
}

// One line for under a tag list: "Translated by Google" when one of `tags` shows a
// translation ML Kit made (on-device translation on Android, whose terms ask for the
// credit; main/translation/attribution.ts), by the provider stored with each
// translation, not the provider active now. Nothing otherwise. `translations` is what
// useTagTranslations returned.
export function TagAttribution({ tags, translations, style }) {
  const { t } = useTranslation();
  const sources = SOURCES.get(translations);
  if (!sources) return null;
  const list = Array.isArray(tags) ? tags : [];
  const credited = list.some(
    tag =>
      providerNeedsGoogleAttribution(sources.madeBy.get(tag), Platform.OS) &&
      showsTranslation(tag, translations.get(tag)),
  );
  if (!credited) return null;
  return <Text style={[local.attribution, style]}>{t('translation_attribution_google')}</Text>;
}

const local = StyleSheet.create({
  attribution: { fontSize: 12, marginTop: 6 },
  original: { opacity: 0.7, fontWeight: 'normal' },
});
