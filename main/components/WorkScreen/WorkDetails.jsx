import React from 'react';
import { PixelRatio, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatAO3Date } from '../../utils/dates';
import { hairline, radius } from '../../utils/tokens';
import { isWorkComplete } from '../../utils/workStatus';
import { TagAttribution, TagText, useTagTranslations } from '../../screens/translation/tagTranslation';

const TAGS_SHOWN = 12;
const TAGS_SHOWN_COMPACT = 6;
// Above the chapters: room for the longest label, French "Avertissements", so that the values
// stand under each other in every language.
const LABEL_WIDTH = 102;
const GAP = 8;
// A finger needs more height than a tag has: up to the next line of them.
const REACH = { top: GAP, bottom: GAP };

const number = value => (typeof value === 'number' ? value.toLocaleString() : value || '?');

const allTagsOf = work => (work?.tags ?? []).map(tag => (typeof tag === 'string' ? tag : tag.name));
const tagsShown = (work, compact) => allTagsOf(work).slice(0, compact ? TAGS_SHOWN_COMPACT : TAGS_SHOWN);
const warningsOf = work => (Array.isArray(work?.warnings) ? work.warnings : []);
// Several stand in one text ("F/M, M/M"). AO3's lists and its pages have a word for none.
const categoriesOf = work =>
  (work?.category || '').split(', ').filter(text => text && text !== 'None' && text !== 'No category');

/**
 * The translations of the tags that WorkDetails shows. For the page, which keeps them while the
 * details move from above the chapters to their side. `revision`: of the settings they depend on,
 * null until these are read.
 */
export const useDetailTranslations = (work, compact, revision) =>
  useTagTranslations(tagsShown(work, compact), {
    enabled: revision !== null,
    revision,
    workId: work?.id,
    vocabulary: [work?.rating, ...categoriesOf(work), ...warningsOf(work)].filter(
      text => typeof text === 'string' && text,
    ),
  });

/**
 * What AO3 says of a work, laid out in its page. A tap on a tag searches for it.
 * `compact`: above the chapters, where the numbers of the work stand under its title. Else beside
 * them, on a wide tablet window.
 */
const WorkDetails = ({ work, translations, compact = false, theme, openTagSearch, onShowAllTags }) => {
  const { t } = useTranslation();
  const tags = tagsShown(work, compact);
  const categories = categoriesOf(work);
  // As the button to read on does, on a phone.
  const textScale = PixelRatio.getFontScale();
  const stacked = compact && textScale > 1.3;

  const value = [styles.value, { color: theme.textColor }];
  const fromAO3 = text => <TagText tag={text} translation={translations.get(text)} style={value} />;
  const rows = [
    ['screen_advancedSearch_label_rating', work.rating && fromAO3(work.rating)],
    ['screen_advancedSearch_label_warnings', warningsOf(work).map(text => <View key={text}>{fromAO3(text)}</View>)],
    [
      'screen_advancedSearch_label_categories',
      categories.length > 0 && (
        <Text style={value}>
          {categories.map((text, i) => (
            <React.Fragment key={text}>
              {i > 0 && ', '}
              {fromAO3(text)}
            </React.Fragment>
          ))}
        </Text>
      ),
    ],
  ];
  const numbers = [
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
  ];
  const shown = (compact ? rows : [...rows, ...numbers]).filter(([, content]) => content && content.length !== 0);

  return (
    <View>
      {tags.length > 0 && (
        <View style={styles.tags}>
          {tags.map(tag => (
            <TouchableOpacity
              key={tag}
              style={[styles.tag, { backgroundColor: theme.tagBackground }]}
              onPress={() => openTagSearch(tag)}
              hitSlop={REACH}
              accessibilityRole="button"
            >
              <TagText
                tag={tag}
                translation={translations.get(tag)}
                style={[styles.tagText, { color: theme.tagTextColor }]}
                numberOfLines={compact ? 1 : undefined}
              />
            </TouchableOpacity>
          ))}
          {/* Also where fewer fit: the sheet chooses tags for a search. */}
          <TouchableOpacity
            style={[styles.tag, styles.allTags, { borderColor: theme.primaryColor }]}
            onPress={onShowAllTags}
            hitSlop={REACH}
            accessibilityRole="button"
          >
            <Text style={[styles.tagText, { color: theme.primaryColor }]}>
              {t('component_book_details_modal_see_all_tags', { count: allTagsOf(work).length })}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      <TagAttribution tags={tags} translations={translations} style={{ color: theme.secondaryTextColor }} />

      {/* None on a work that an old version stored, until it is loaded anew. */}
      <View style={shown.length > 0 && [styles.rows, compact && styles.rowsCompact, { borderTopColor: theme.borderColor }]}>
        {shown.map(([label, content]) => (
          <View key={label} style={[styles.row, compact && styles.rowCompact, stacked && styles.rowStacked]} accessible>
            <Text
              style={[
                styles.label,
                compact ? !stacked && { minWidth: LABEL_WIDTH * textScale } : styles.labelBeside,
                { color: theme.secondaryTextColor },
              ]}
            >
              {t(label)}
            </Text>
            <View style={!stacked && styles.valueBox}>
              {typeof content === 'string' ? <Text style={value}>{content}</Text> : content}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: GAP, marginTop: 8 },
  tag: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, maxWidth: '100%' },
  tagText: { fontSize: 13 },
  allTags: { borderWidth: 1, paddingVertical: 5 },
  rows: { marginTop: 20, paddingTop: 12, borderTopWidth: hairline },
  rowsCompact: { marginTop: 14, paddingTop: 8 },
  row: { flexDirection: 'row', paddingVertical: 5, columnGap: 16 },
  rowCompact: { columnGap: 8 },
  rowStacked: { flexDirection: 'column', rowGap: 2 },
  label: { fontSize: 14 },
  labelBeside: { width: '30%' },
  valueBox: { flex: 1 },
  value: { fontSize: 14 },
});

export default WorkDetails;
