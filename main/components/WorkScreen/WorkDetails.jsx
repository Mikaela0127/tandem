import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../../utils/dates';
import { hairline, radius } from '../../utils/tokens';
import { isWorkComplete } from '../../utils/workStatus';
import { TagAttribution, TagText, useTagTranslations } from '../../screens/translation/tagTranslation';

const TAGS_SHOWN = 12;

const number = value => (typeof value === 'number' ? value.toLocaleString() : value || '?');

/**
 * What the "More info" sheet says of a work, laid out in the page: for the part beside the
 * chapters, on a wide tablet window. A tap on a tag searches for it, as in the sheet.
 */
const WorkDetails = ({ work, theme, openTagSearch, onShowAllTags }) => {
  const { t } = useTranslation();
  const allTags = (work.tags ?? []).map(tag => (typeof tag === 'string' ? tag : tag.name));
  const tags = allTags.slice(0, TAGS_SHOWN);
  const warnings = Array.isArray(work.warnings) ? work.warnings : [];
  const words = [work.rating, work.category, ...warnings].filter(text => typeof text === 'string' && text);
  const translations = useTagTranslations(tags, { workId: work.id, vocabulary: words });

  const fromAO3 = text => (
    <TagText tag={text} translation={translations.get(text)} style={[styles.value, { color: theme.textColor }]} />
  );
  const rows = [
    ['screen_advancedSearch_label_rating', work.rating && fromAO3(work.rating)],
    ['screen_advancedSearch_label_warnings', warnings.map(text => <View key={text}>{fromAO3(text)}</View>)],
    ['screen_advancedSearch_label_categories', work.category && fromAO3(work.category)],
    ['screen_advancedSearch_label_word_count', number(work.words)],
    [
      'screen_work_chapters_header',
      `${work.currentChapter ?? '?'}/${Number(work.chapterCount) || '?'} · ${t(
        isWorkComplete(work) ? 'screen_work_complete' : 'screen_work_in_progress',
      )}`,
    ],
    ['screen_advancedSearch_label_kudos', number(work.kudos)],
    ['screen_advancedSearch_label_bookmarks', number(work.bookmarks)],
    ['screen_advancedSearch_label_hits', number(work.hits)],
    ['screen_advancedSearch_sort_date_updated', work.updated ? formatAO3Date(work.updated) : t('general_unknown')],
    ['screen_advancedSearch_label_language', work.language || t('general_unknown')],
  ].filter(([, value]) => value && value.length !== 0);

  return (
    <View>
      {tags.length > 0 && (
        <View style={styles.tags}>
          {tags.map(tag => (
            <TouchableOpacity
              key={tag}
              style={[styles.tag, { backgroundColor: theme.tagBackground }]}
              onPress={() => openTagSearch(tag)}
              accessibilityRole="button"
            >
              <TagText
                tag={tag}
                translation={translations.get(tag)}
                style={[styles.tagText, { color: theme.tagTextColor }]}
              />
            </TouchableOpacity>
          ))}
          {/* Also where fewer fit: the sheet chooses tags for a search. */}
          <TouchableOpacity
            style={[styles.tag, styles.allTags, { borderColor: theme.primaryColor }]}
            onPress={onShowAllTags}
            accessibilityRole="button"
          >
            <Text style={[styles.tagText, { color: theme.primaryColor }]}>
              {t('component_book_details_modal_see_all_tags', { count: allTags.length })}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      <TagAttribution tags={tags} translations={translations} style={{ color: theme.secondaryTextColor }} />

      <View style={[styles.rows, { borderTopColor: theme.borderColor }]}>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.row} accessible>
            <Text style={[styles.label, { color: theme.secondaryTextColor }]}>{t(label)}</Text>
            <View style={styles.valueBox}>
              {typeof value === 'string' ? (
                <Text style={[styles.value, { color: theme.textColor }]}>{value}</Text>
              ) : (
                value
              )}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8, marginTop: 8 },
  tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, maxWidth: '100%' },
  tagText: { fontSize: 13 },
  allTags: { borderWidth: 1, paddingVertical: 5 },
  rows: { marginTop: 20, paddingTop: 12, borderTopWidth: hairline },
  row: { flexDirection: 'row', paddingVertical: 5, columnGap: 16 },
  label: { fontSize: 14, width: '30%' },
  valueBox: { flex: 1 },
  value: { fontSize: 14 },
});

export default WorkDetails;
