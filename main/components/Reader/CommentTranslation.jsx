// A comment's text with "Translate this comment" under it (translation design 11.3).
// The translation takes the original's place, with a switch back.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ResultAttribution, translateComment } from '../../screens/translation/resultTranslation';
import { commentLanguage } from '../../translation/commentText';

// `children`: the comment as it is shown untranslated. `translatedIds`: a Set the screen
// keeps of the comments shown translated, so one scrolled away and back still is.
export function CommentTranslation({ comment, theme, translatedIds, children }) {
  const { t } = useTranslation();
  const lang = useMemo(() => commentLanguage(comment.text ?? ''), [comment.text]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { text, madeBy } or { problem }
  const [showOriginal, setShowOriginal] = useState(false);
  const request = useRef(null);

  const translate = useCallback(async () => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setBusy(true);
    const next = await translateComment(comment.text, lang, mine.signal);
    if (mine.signal.aborted) return;
    setBusy(false);
    setResult(next);
    setShowOriginal(false);
    if (next.text) translatedIds.add(comment.id);
  }, [comment.id, comment.text, lang, translatedIds]);

  useEffect(() => {
    if (translatedIds.has(comment.id)) translate(); // stored: nothing is sent
    return () => request.current?.abort();
  }, [comment.id, translatedIds, translate]);

  const onPress = () => {
    if (!result?.text) {
      translate();
      return;
    }
    if (showOriginal) translatedIds.add(comment.id);
    else translatedIds.delete(comment.id);
    setShowOriginal(v => !v);
  };

  // Already Chinese, or no words at all.
  if (lang === 'zh' || lang === null) return children;
  const translated = result?.text && !showOriginal;
  const label = translated
    ? 'translation_results_show_original'
    : result?.text
      ? 'translation_results_show_translation'
      : 'component_comments_translate';
  return (
    <>
      {translated ? <Text style={[styles.text, { color: theme.textColor }]}>{result.text}</Text> : children}
      {translated ? <ResultAttribution madeBy={result.madeBy} style={{ color: theme.secondaryTextColor }} /> : null}
      {result?.problem ? (
        <Text style={[styles.problem, { color: theme.secondaryTextColor }]}>{t(result.problem)}</Text>
      ) : null}
      <View style={styles.row}>
        <TouchableOpacity
          onPress={onPress}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ busy }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.action, { color: theme.primaryColor }]}>{t(label)}</Text>
        </TouchableOpacity>
        {busy ? <ActivityIndicator size="small" color={theme.primaryColor} /> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  text: { textAlign: 'left', fontSize: 14 },
  problem: { fontSize: 12, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, marginBottom: 6 },
  action: { fontSize: 13 },
});
