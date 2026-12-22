// A comment's text with "Translate this comment" under it (translation design 11.3).
// The translation takes the original's place, with a switch back.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ResultAttribution, translateComment } from '../../screens/translation/resultTranslation';
import { commentLanguage } from '../../translation/commentText';

// `children`: the comment as it is shown untranslated. `kept`: a Map the screen keeps of
// the translations by comment id, so a comment scrolled away and back is as it was and
// nothing is sent again.
export function CommentTranslation({ comment, theme, kept, children }) {
  const { t } = useTranslation();
  const lang = useMemo(() => commentLanguage(comment.text ?? ''), [comment.text]);
  const [busy, setBusy] = useState(false);
  // { text, madeBy, showOriginal } or { problem }
  const [result, setResult] = useState(() => kept.get(comment.id) ?? null);
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);

  const translate = async () => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setBusy(true);
    const next = await translateComment(comment.text, lang, mine.signal);
    if (mine.signal.aborted) return;
    setBusy(false);
    show(next);
  };

  const show = next => {
    setResult(next);
    if (next.text) kept.set(comment.id, next);
  };

  const onPress = () => {
    if (!result?.text) {
      translate();
      return;
    }
    show({ ...result, showOriginal: !result.showOriginal });
  };

  // Already Chinese, or no words at all.
  if (lang === 'zh' || lang === null) return children;
  const translated = result?.text && !result.showOriginal;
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
          // Android reads a busy control without a label as "busy" alone.
          accessibilityLabel={t(label)}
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
  text: { textAlign: 'left', fontSize: 14, lineHeight: 20 },
  problem: { fontSize: 12, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  action: { fontSize: 13 },
});
