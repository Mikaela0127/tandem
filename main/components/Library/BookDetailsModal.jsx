import React, { useContext, useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { getTempPreset, setTempPreset } from '../../storage/jsonSearches';
import { AppContext } from '../../app';
import { useDialogInsets } from '../../utils/dialogInsets';
import { IS_TABLET } from '../../utils/tablet';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';
import { TagAttribution, TagText, useTagTranslations } from '../../screens/translation/tagTranslation';
import { ResultAttribution, showsResult, useResultTranslation } from '../../screens/translation/resultTranslation';

const BookDetailsModal = ({
  book,
  isOpen,
  onClose,
  mode,
  theme,
  onShowAllTags,
  openTagSearch,
}) => {
  const { openSearch } = useContext(AppContext);

  const [selected, setSelected] = useState({});

  const MAX_TAGS_IN_SUMMARY_MODAL = 5;

  const showTagsSection =
    mode === 'summary' || mode === 'full' || mode === 'allTags';
  const showWarningsSection = mode === 'summary' || mode === 'full';
  const showDescriptionSection = mode === 'summary' || mode === 'full';
  const showMetadataSection = mode === 'full';

  const allTags = Array.isArray(book?.tags) ? book.tags : [];
  const shownTags =
    (mode === 'summary' || mode === 'full') &&
    allTags.length > MAX_TAGS_IN_SUMMARY_MODAL
      ? allTags.slice(0, MAX_TAGS_IN_SUMMARY_MODAL)
      : allTags;
  // Translated tags (translation design 11.1), only while the sheet is open and only
  // the tags it shows. Taps and filters below keep using the original tag.
  const tagTranslations = useTagTranslations(showTagsSection ? shownTags : [], {
    enabled: isOpen,
    workId: book?.id,
    vocabulary:
      showWarningsSection && Array.isArray(book?.warnings) ? book.warnings : [],
  });

  const { t } = useTranslation();
  const dialogInsets = useDialogInsets();
  // "Translate search results": the summary while the sheet shows it.
  const summaryShown = isOpen && showDescriptionSection && !!book?.description;
  // The title is not shown here, so it is not asked for.
  const translated = useResultTranslation(summaryShown ? book : null, { title: false, summary: summaryShown });
  const [showOriginalSummary, setShowOriginalSummary] = useState(false);
  useEffect(() => setShowOriginalSummary(false), [book?.id]);
  const summaryTranslated = summaryShown && showsResult(book.description, translated.summary);

  let modalTitle = t('component_book_details_modal_title', {
    title: book.title,
  });
  if (mode === 'summary') {
    modalTitle = t('component_book_details_modal_title_tags_and_warning', {
      title: book.title,
    });
  } else if (mode === 'allTags') {
    modalTitle = t('component_book_details_modal_title_tags', {
      title: book.title,
    });
  }

  function tagLongedPressed(tag) {
    if (mode !== 'allTags') {
      return;
    }

    setSelected(p => {
      const current = p[tag];
      const next =
        current === 'include'
          ? 'exclude'
          : current === 'exclude'
          ? undefined
          : 'include';
      return { ...p, [tag]: next };
    });
  }

  function tagShortPress(tag) {
    openTagSearch(tag);
  }

  async function applyTag(tags = undefined) {
    const included = [];
    const excluded = [];

    Object.entries(tags || selected).forEach(([tag, state]) => {
      if (state === 'include') {
        included.push({ id: `custom-${tag}`, name: tag });
      } else if (state === 'exclude') {
        excluded.push({ id: `custom-${tag}`, name: tag });
      }
    });

    const current = await getTempPreset();
    const currentPreset = current?.preset || {};

    // Normalize strings → objects and merge without duplicates (by name, case-insensitive)
    const normalizeTag = item => {
      if (typeof item === 'string') {
        return { id: `custom-${item}`, name: item };
      }
      if (item && typeof item === 'object' && item.name) {
        return item;
      }
      return null;
    };

    const mergeTagArrays = (existing = [], incoming = []) => {
      const map = new Map();
      [...existing, ...incoming].forEach(item => {
        const normalized = normalizeTag(item);
        if (normalized) {
          map.set(normalized.name.toLowerCase(), normalized);
        }
      });
      return Array.from(map.values());
    };

    await setTempPreset({
      timestamp: Date.now(),
      preset: {
        ...currentPreset,
        additionalTags: mergeTagArrays(currentPreset.additionalTags, included),
        excludedAdditionalTags: mergeTagArrays(
          currentPreset.excludedAdditionalTags,
          excluded,
        ),
      },
    });

    onClose();
    openSearch();
  }

  // In the sheet of all tags the colour of a tag says whether the search takes it.
  function tagLabel(tag) {
    if (mode !== 'allTags') return undefined;
    const state =
      selected[tag] === 'include'
        ? t('component_book_details_modal_tag_included')
        : selected[tag] === 'exclude'
        ? t('component_book_details_modal_tag_excluded')
        : null;
    return [...new Set([tagTranslations.get(tag), tag, state])].filter(Boolean).join(', ');
  }

  const hasSelectedTags = Object.values(selected).some(
    value => value === 'include' || value === 'exclude',
  );

  return (
    <Modal
      visible={isOpen}
      animationType="fade"
      transparent={true}
      onRequestClose={onClose}
    >
      {isOpen && (
        <SafeAreaView style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />

          <View
            style={[styles.modalContainerWrapper, IS_TABLET && { paddingTop: Math.max(16, dialogInsets.top) }]}
            pointerEvents="box-none"
          >
            <View style={[styles.modalContainer, { backgroundColor: theme.cardBackground }]}>
              <View
                style={[
                  styles.modal,
                  { backgroundColor: theme.cardBackground, borderColor: theme.borderColor },
                ]}
                onAccessibilityEscape={onClose}
              >
                <View
                  style={[
                    styles.header,
                    { borderBottomColor: theme.borderColor },
                  ]}
                >
                  <Text
                    style={[styles.title, { color: theme.textColor }]}
                    numberOfLines={2}
                    accessibilityRole="header"
                  >
                    {modalTitle}
                  </Text>
                  <TouchableOpacity
                    onPress={onClose}
                    style={styles.closeButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('general_close')}
                  >
                    <Icon name="close" size={24} color={theme.iconColor} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.content}
                  contentContainerStyle={styles.contentContainer}
                  nestedScrollEnabled={true}
                  showsVerticalScrollIndicator={true}
                >
                  <View style={{ marginBottom: 16 }}>
                    {showTagsSection && (
                      <View style={styles.section}>
                        <View style={styles.sectionHeader}>
                          <Icon
                            name="local-offer"
                            size={18}
                            color={theme.primaryColor}
                          />
                          <Text
                            style={[
                              styles.sectionTitle,
                              { color: theme.textColor },
                            ]}
                            accessibilityRole="header"
                          >
                            {t('component_book_details_modal_tags')}
                          </Text>
                        </View>
                        {book.tags && book.tags.length > 0 ? (
                          <View style={styles.tagsContainer}>
                            {shownTags.map((tag, index) => (
                              <TouchableOpacity
                                key={index}
                                style={[
                                  styles.tag,
                                  {
                                    backgroundColor:
                                      selected[tag] === 'include'
                                        ? theme.tagSelectedBackground
                                        : selected[tag] === 'exclude'
                                        ? theme.tagExcludedBackground
                                        : theme.tagBackground,
                                  },
                                ]}
                                onPress={() => {
                                  if (hasSelectedTags && mode === 'allTags') {
                                    tagLongedPressed(tag);
                                  } else {
                                    tagShortPress(tag);
                                  }
                                }}
                                onLongPress={() => tagLongedPressed(tag)}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel={tagLabel(tag)}
                                accessibilityActions={
                                  mode === 'allTags'
                                    ? [{ name: 'select', label: t('component_book_details_modal_tag_select') }]
                                    : undefined
                                }
                                onAccessibilityAction={event => {
                                  if (event.nativeEvent.actionName === 'select') tagLongedPressed(tag);
                                }}
                              >
                                <TagText
                                  tag={tag}
                                  translation={tagTranslations.get(tag)}
                                  style={[
                                    styles.tagText,
                                    {
                                      color:
                                        selected[tag] === 'include'
                                          ? theme.tagSelectedTextColor
                                          : selected[tag] === 'exclude'
                                          ? theme.tagExcludedTextColor
                                          : theme.tagTextColor,
                                    },
                                  ]}
                                />
                              </TouchableOpacity>
                            ))}
                            {(mode === 'summary' || mode === 'full') &&
                              book.tags.length > MAX_TAGS_IN_SUMMARY_MODAL &&
                              onShowAllTags && (
                                <TouchableOpacity
                                  style={[
                                    styles.seeAllButton,
                                    { borderColor: theme.primaryColor },
                                  ]}
                                  onPress={onShowAllTags}
                                  accessibilityRole="button"
                                >
                                  <Text
                                    style={[
                                      styles.seeAllText,
                                      { color: theme.primaryColor },
                                    ]}
                                  >
                                    {t(
                                      'component_book_details_modal_see_all_tags',
                                      { count: book.tags.length },
                                    )}
                                  </Text>
                                </TouchableOpacity>
                              )}
                          </View>
                        ) : (
                          <Text
                            style={[
                              styles.noDataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_book_details_modal_no_tags')}
                          </Text>
                        )}
                        <TagAttribution
                          tags={shownTags}
                          translations={tagTranslations}
                          style={{ color: theme.secondaryTextColor }}
                        />
                      </View>
                    )}

                    {showWarningsSection && (
                      <View style={styles.section}>
                        <View style={styles.sectionHeader}>
                          <Icon name="warning" size={18} color={theme.warningTextColor} />
                          <Text
                            style={[
                              styles.sectionTitle,
                              { color: theme.textColor },
                            ]}
                            accessibilityRole="header"
                          >
                            {t('component_book_details_modal_warnings')}
                          </Text>
                        </View>
                        {book.warnings && book.warnings.length > 0 ? (
                          <ScrollView
                            horizontal
                            nestedScrollEnabled={true}
                            showsHorizontalScrollIndicator={false}
                          >
                            <View style={styles.warningsContainer}>
                              {book.warnings.map((warning, index) => (
                                <View
                                  key={index}
                                  style={[
                                    styles.warning,
                                    {
                                      backgroundColor: theme.warningBackground,
                                    },
                                  ]}
                                >
                                  <TagText
                                    tag={warning}
                                    translation={tagTranslations.get(warning)}
                                    style={[
                                      styles.warningText,
                                      { color: theme.warningTextColor },
                                    ]}
                                  />
                                </View>
                              ))}
                            </View>
                          </ScrollView>
                        ) : (
                          <Text
                            style={[
                              styles.noDataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_book_details_modal_no_warnings')}
                          </Text>
                        )}
                      </View>
                    )}

                    {showDescriptionSection && (
                      <View style={styles.section}>
                        <View style={styles.sectionHeader}>
                          <Icon
                            name="description"
                            size={18}
                            color={theme.iconColor}
                          />
                          <Text
                            style={[
                              styles.sectionTitle,
                              { color: theme.textColor },
                            ]}
                            accessibilityRole="header"
                          >
                            {t('component_book_details_modal_desc')}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.description,
                            { color: theme.textColor },
                          ]}
                        >
                          {summaryTranslated && !showOriginalSummary ? translated.summary : book.description}
                        </Text>
                        {summaryTranslated && (
                          <>
                            <TouchableOpacity
                              onPress={() => setShowOriginalSummary(v => !v)}
                              accessibilityRole="button"
                            >
                              <Text style={[styles.summaryToggle, { color: theme.primaryColor }]}>
                                {showOriginalSummary
                                  ? t('translation_results_show_translation')
                                  : t('translation_results_show_original')}
                              </Text>
                            </TouchableOpacity>
                            <ResultAttribution madeBy={translated.madeBy} style={{ color: theme.secondaryTextColor }} />
                          </>
                        )}
                      </View>
                    )}

                    {showMetadataSection && (
                      <View style={styles.metadata}>
                        <View style={styles.metadataRow}>
                          <Icon
                            name="schedule"
                            size={14}
                            color={theme.iconColor}
                          />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_updated', {
                              date: book.lastUpdated,
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="favorite" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_kudos', {
                              count: book.likes?.toLocaleString() || '?',
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="book" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_chapter', {
                              chapters:
                                book.currentChapter +
                                '/' +
                                (book.chapterCount || '?'),
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="bookmark" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_bookmarks', {
                              bookmarks: book.bookmarks?.toLocaleString() || 0,
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="visibility" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_views', {
                              views: book.views?.toLocaleString() || 0,
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="text-snippet" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_words', {
                              words: book.words?.toLocaleString() || 0,
                            })}
                          </Text>
                        </View>
                        <View style={styles.metadataRow}>
                          <Icon name="language" size={14} color={theme.iconColor} />
                          <Text
                            style={[
                              styles.metadataText,
                              { color: theme.secondaryTextColor },
                            ]}
                          >
                            {t('component_generic_language', {
                              language: book.language || t('general_unknown'),
                            })}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                </ScrollView>

                {hasSelectedTags && (
                  <View
                    style={[
                      styles.footer,
                      { borderTopColor: theme.borderColor },
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.footerButton,
                        styles.clearButton,
                        { borderColor: theme.primaryColor },
                      ]}
                      onPress={() => setSelected({})}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.footerButtonText,
                          { color: theme.primaryColor },
                        ]}
                      >
                        {t('component_book_details_modal_clear')}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.footerButton,
                        styles.applyButton,
                        { backgroundColor: theme.accentFill },
                      ]}
                      onPress={() => applyTag()}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.footerButtonText,
                          { color: theme.onAccent },
                        ]}
                      >
                        {t('component_book_details_modal_apply')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          </View>
        </SafeAreaView>
      )}
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    position: 'relative',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: backdropColor,
  },
  modalContainerWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 60,
  },
  // As high as its content, within the screen.
  modalContainer: {
    width: '90%',
    ...(IS_TABLET && { maxWidth: 560 }),
    flexShrink: 1,
    borderRadius: radius.surface,
    // Here and not on `modal`, whose overflow: 'hidden' would clip it on iOS.
    ...dialogShadow,
  },
  modal: {
    flexShrink: 1,
    borderRadius: radius.surface,
    padding: 0,
    overflow: 'hidden',
    borderWidth: hairline,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: hairline,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    marginRight: 12,
  },
  closeButton: {
    padding: 4,
  },
  content: {
    flexGrow: 0,
    flexShrink: 1,
    padding: 20,
  },
  contentContainer: {
    flexGrow: 0,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  tagText: {
    fontSize: 12,
  },
  seeAllButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '500',
  },
  warningsContainer: {
    flexDirection: 'row',
    gap: 8,
  },
  warning: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  warningText: {
    fontSize: 12,
  },
  summaryToggle: {
    fontSize: 12,
    marginTop: 6,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
  },
  metadataContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metadata: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metadataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
    marginBottom: 8,
  },
  metadataText: {
    fontSize: 12,
    marginLeft: 4,
  },
  noDataText: {
    fontSize: 14,
    fontStyle: 'italic',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    padding: 16,
    borderTopWidth: hairline,
  },
  footerButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.controlInner,
  },
  clearButton: {
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  applyButton: {
    borderWidth: 0,
  },
  footerButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default BookDetailsModal;
