import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import BookDetailsModal from './BookDetailsModal';
import QuickActionsModal from './QuickActionsModal';
import HtmlTextRenderer from '../common/HtmlTextRenderer';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { getJsonSettings } from '../../storage/jsonSettings';
import { hairline, mono, radius } from '../../utils/tokens';
import {
  ResultAttribution,
  ResultTitle,
  showsResult,
  useResultTranslation,
} from '../../screens/translation/resultTranslation';

const imageMappings = {
  rating: {
    'General Audiences': require('../../res/status/public/icon-general-public.png'),
    'Teen And Up Audiences': require('../../res/status/public/icon-teen-public.png'),
    Mature: require('../../res/status/public/icon-mature-public.png'),
    Explicit: require('../../res/status/public/icon-explicite-public.png'),
    'Not Rated': require('../../res/status/public/icon-unknown-public.png'),
    default: require('../../res/status/public/icon-unknown-public.png'),
  },
  category: {
    'F/F': require('../../res/status/relationship/icon-ff-relationships.png'),
    'F/M': require('../../res/status/relationship/icon-inter-relationships.png'),
    'M/M': require('../../res/status/relationship/icon-mm-relationships.png'),
    Multi: require('../../res/status/relationship/icon-multiple-relationships.png'),
    Gen: require('../../res/status/relationship/icon-none-relationships.png'),
    Other: require('../../res/status/relationship/icon-other-relationships.png'),
    None: require('../../res/status/relationship/icon-none-relationships.png'),
    default: require('../../res/status/relationship/icon-unknown-relationships.png'),
  },
  warningStatus: {
    'Creator Chose Not To Use Archive Warnings': require('../../res/status/warnings/icon-unspecified-warning.png'),
    WarningGiven: require('../../res/status/warnings/icon-has-warning.png'),
    'No Archive Warnings Apply': require('../../res/status/warnings/icon-unknown-warning.png'),
    ExternalWork: require('../../res/status/warnings/icon-web-warning.png'),
    default: require('../../res/status/warnings/icon-unknown-warning.png'),
  },
  isCompleted: {
    true: require('../../res/status/status/icon-done-status.png'),
    false: require('../../res/status/status/icon-unfinished-status.png'),
    null: require('../../res/status/status/icon-unknown-status.png'),
    undefined: require('../../res/status/status/icon-unknown-status.png'),
  },
};

const BookCard = ({ book, viewMode, theme, onUpdate, setScreens, libraryDAO, workDAO, settingsDAO, historyDAO, progressDAO, kudoHistoryDAO, openTagSearch, showDate = true, jsonSettings, chapterDAO }) => {
  const navigation = useNavigation();

  const [isMainModalOpen, setIsMainModalOpen] = useState(false);
  const [isAllTagsModalOpen, setIsAllTagsModalOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [badgeColor, setBadgeColor] = useState();

  useEffect(() => {
    if (!jsonSettings?.showStatusBadge) {
      return;
    }

    async function getBadgeColor() {
      const work = await workDAO.get(book.id);

      if (!work) {
        return;
      }

      const history = await progressDAO.getProgressList(book.id);
      if (history?.length === 0) {
        setBadgeColor(theme.statusBadge.clicked);
        return;
      }

      const chapters = await chapterDAO.getChaptersForWork(book.id);
      const lastChapter = chapters[chapters.length - 1];
      const prog = await progressDAO.get(book.id, lastChapter.id);

      if (prog >= 0.9) {
        setBadgeColor(theme.statusBadge.finished);
      } else {
        setBadgeColor(theme.statusBadge.started);
      }
    }

    if (jsonSettings?.showStatusBadge) getBadgeColor();

  }, [book.id, chapterDAO, jsonSettings, progressDAO, theme.statusBadge.clicked, theme.statusBadge.finished, theme.statusBadge.started, workDAO]);

  const isSmall = viewMode === 'small';
  const isMed = viewMode === 'med';
  const isFull = viewMode === 'full';

  const showDescriptionInCard = isFull;
  const showTagsWarningsButton = !isSmall;
  const showMetadataInCard = !isSmall;

  const { t } = useTranslation();
  // "Translate search results": the title always, the summary while it is shown.
  const translated = useResultTranslation(book, { summary: showDescriptionInCard && !!book.description });
  const [showOriginalSummary, setShowOriginalSummary] = useState(false);
  const summaryTranslated = showDescriptionInCard && showsResult(book.description, translated.summary);
  // Another work in this card starts with its translation again.
  useEffect(() => setShowOriginalSummary(false), [book.id]);

  let buttonText = t("component_book_card_show_more_button");
  if (isMed) {
    buttonText = t("component_book_card_show_more_button_med");
  }

  const ratingImage = imageMappings.rating[book.rating] || imageMappings.rating.default;
  let categoryImage = imageMappings.category[book.category] || imageMappings.category.default;
  let warningImage = imageMappings.warningStatus[book.warnings] || imageMappings.warningStatus.default;
  let statusImage = imageMappings.isCompleted[book.isCompleted] || imageMappings.isCompleted.null;

  //Additional checks
  if (book.category && book.category.split(" ").length > 1 && book.category !== "No category") {
    categoryImage = imageMappings.category.Multi;
  }

  if (book.warningStatus === 'Yes') {
    warningImage = imageMappings.warningStatus.WarningGiven;
  }

  if (book.isCompleted === null) {
    if (book.chapterCount === book.currentChapter) {
      statusImage = imageMappings.isCompleted.true
    } else {
      statusImage = imageMappings.isCompleted.false
    }
  }

  const images = [ratingImage, categoryImage, warningImage, statusImage];
  const gridSize = isSmall ? 50 : 75;
  const imageSize = gridSize / 2;

  function handleClick() {
    navigation.push('Work', {
      workId: book.id,
      currentTheme: theme,
      libraryDAO,
      workDAO,
      settingsDAO,
      historyDAO,
      progressDAO,
      kudoHistoryDAO,
      openTagSearch,
      chapterDAO,
    })
    if (!badgeColor && jsonSettings?.showStatusBadge) {
      setBadgeColor(theme.statusBadge.clicked);
    }
  }

  // Demo: how far the reader is, one query per card. The real version joins it in LibraryDAO.
  const [reading, setReading] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const chapters = await chapterDAO?.getChaptersForWork(book.id);
      if (!chapters?.length) return;
      for (let n = chapters.length - 1; n >= 0; n--) {
        const progress = await progressDAO.get(book.id, chapters[n].id);
        if (progress > 0) {
          if (live) setReading({ number: n + 1, total: chapters.length, progress });
          return;
        }
      }
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [book.id, chapterDAO, progressDAO]);

  if (isFull) {
    const tone = RATING_TONES[book.rating] ?? RATING_TONES.default;
    const tags = (book.tags ?? []).map(tag => (typeof tag === 'string' ? tag : tag.name));
    const warnings = (book.warnings ?? []).map(w => (typeof w === 'string' ? w : w.name));
    // An archive warning must never disappear from the card.
    const warning = warnings.some(w => w && !/^(No Archive Warnings|Creator Chose Not)/.test(w))
      ? '有警告'
      : warnings.some(w => /^Creator Chose Not/.test(w))
      ? '作者未標警告'
      : null;
    const facts = [
      book.category,
      book.isCompleted || (book.chapterCount && String(book.chapterCount) === String(book.currentChapter)) ? '已完結' : '連載中',
      book.language,
    ].filter(Boolean);
    const numbers = [
      `${book.words?.toLocaleString() ?? '?'} 字`,
      `${book.currentChapter}/${book.chapterCount || '?'} 章`,
      `${book.likes?.toLocaleString() ?? '?'} 讚`,
    ].join(' · ');
    return (
      <TouchableOpacity
        onPress={handleClick}
        onLongPress={() => setIsQuickActionsOpen(true)}
        activeOpacity={0.7}
        style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}
      >
        <Text style={[demo.title, { color: theme.textColor }]}>{translated.title || book.title}</Text>
        <Text style={[demo.author, { color: theme.secondaryTextColor }]}>{book.author}</Text>
        <View style={demo.facts}>
          <View style={[demo.rating, { backgroundColor: tone.fill }]}>
            <Text style={[demo.ratingText, { color: tone.ink }]}>{tone.letter}</Text>
          </View>
          <Text style={[demo.factText, { color: theme.secondaryTextColor }]}>{facts.join(' · ')}</Text>
          {warning ? <Text style={[demo.factText, { color: theme.warningTextColor }]}>{` · ${warning}`}</Text> : null}
        </View>
        {book.description ? (
          <Text style={[demo.summary, { color: theme.textColor }]} numberOfLines={3}>
            {translated.summary || book.description}
          </Text>
        ) : null}
        <TouchableOpacity style={demo.tags} onPress={() => setIsMainModalOpen(true)}>
          {tags.slice(0, 3).map(tag => (
            <Text key={tag} style={[demo.tag, { backgroundColor: theme.tagBackground, color: theme.tagTextColor }]}>
              {tag}
            </Text>
          ))}
          {tags.length > 3 ? (
            <Text style={[demo.tag, { backgroundColor: theme.tagBackground, color: theme.secondaryTextColor }]}>
              +{tags.length - 3}
            </Text>
          ) : null}
        </TouchableOpacity>
        <View style={demo.numbers}>
          <Text style={[demo.number, { color: theme.secondaryTextColor }]}>{numbers}</Text>
          <Text style={[demo.number, { color: theme.secondaryTextColor }]}>{String(book.lastUpdated).slice(0, 5)}</Text>
        </View>
        {reading ? (
          <View style={[demo.reading, { borderTopColor: theme.borderColor }]}>
            <Text style={[demo.readingText, { color: theme.primaryColor }]}>讀到第 {reading.number} 章</Text>
            <View style={[demo.track, { backgroundColor: theme.inputBackground }]}>
              <View
                style={[
                  demo.bar,
                  {
                    backgroundColor: theme.accentFill,
                    width: `${(100 * (reading.number - 1 + reading.progress)) / reading.total}%`,
                  },
                ]}
              />
            </View>
            <Text style={[demo.number, { color: theme.secondaryTextColor }]}>{Math.round(reading.progress * 100)}%</Text>
          </View>
        ) : null}
        <QuickActionsModal
          isOpen={isQuickActionsOpen}
          onClose={() => setIsQuickActionsOpen(false)}
          work={book}
          theme={theme}
          libraryDAO={libraryDAO}
          workDAO={workDAO}
        />
        <BookDetailsModal
          book={book}
          isOpen={isMainModalOpen}
          onClose={() => setIsMainModalOpen(false)}
          mode="full"
          theme={theme}
          openTagSearch={openTagSearch}
        />
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      onPress={handleClick}
      onLongPress={() => {
        setIsQuickActionsOpen(!isQuickActionsOpen);
      }}
      activeOpacity={0.7}
      style={[
        styles.card,
        {
          backgroundColor: theme.cardBackground,
          borderColor: theme.borderColor,
        },
        isSmall && styles.smallCard,
      ]}
    >
      <View style={[styles.imageSection, isSmall && styles.smallImageSection]}>
        {/* Status image grid */}
        {badgeColor && (
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: badgeColor },
            ]}
          />
        )}
        <View
          style={[
            styles.imageGrid,
            {
              width: gridSize,
              height: gridSize,
              marginRight: 16,
              borderRadius: radius.icon,
              overflow: 'hidden',
            },
          ]}
        >
          <View style={styles.imageRow}>
            <Image
              source={images[0]}
              style={[
                styles.statusImage,
                {
                  width: imageSize,
                  height: imageSize,
                  marginRight: -1,
                  marginBottom: -1,
                },
              ]}
            />
            <Image
              source={images[1]}
              style={[
                styles.statusImage,
                {
                  width: imageSize,
                  height: imageSize,
                  marginBottom: -1,
                },
              ]}
            />
          </View>
          <View style={styles.imageRow}>
            <Image
              source={images[2]}
              style={[
                styles.statusImage,
                {
                  width: imageSize,
                  height: imageSize,
                  marginRight: -1,
                },
              ]}
            />
            <Image
              source={images[3]}
              style={[
                styles.statusImage,
                {
                  width: imageSize,
                  height: imageSize,
                },
              ]}
            />
          </View>
        </View>

        <View style={styles.titleSection}>
          <ResultTitle
            original={book.title}
            translation={translated.title}
            style={[
              styles.title,
              { color: theme.textColor },
              isSmall && styles.smallTitle,
            ]}
          />
          <TouchableOpacity
            onPress={() => {
              navigation.push('User', {
                currentTheme: theme,
                username: book.author,
                onBack: () => navigation.goBack(),
                setScreens: setScreens,
                workDAO: workDAO,
                libraryDAO: libraryDAO,
                historyDAO: historyDAO,
                settingsDAO: settingsDAO,
                progressDAO: progressDAO,
                kudoHistoryDAO: kudoHistoryDAO,
                chapterDAO: chapterDAO,
              });
            }}
          >
            <Text
              style={[
                styles.author,
                { color: theme.secondaryTextColor },
                isSmall && styles.smallAuthor,
              ]}
            >
              {t('screen_work_by_author', { author: book.author })}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {!isSmall && (
        <View style={styles.contentSection}>
          {showTagsWarningsButton &&
            (book.tags.length > 0 || book.warnings.length > 0 || isMed) && (
              <TouchableOpacity
                style={styles.tagsButton}
                onPress={() => setIsMainModalOpen(true)}
              >
                <Icon name="local-offer" size={16} color={theme.primaryColor} />
                <Text
                  style={[styles.tagsButtonText, { color: theme.primaryColor }]}
                >
                  {buttonText}
                </Text>
              </TouchableOpacity>
            )}

          {summaryTranslated && !showOriginalSummary && (
            <Text
              style={[styles.description, { color: theme.textColor }]}
              numberOfLines={jsonSettings?.showFullDescription ? 0 : 3}
            >
              {translated.summary}
            </Text>
          )}

          {showDescriptionInCard &&
            (!summaryTranslated || showOriginalSummary) &&
            book.description &&
            (jsonSettings ? (
              jsonSettings.showFullDescription && jsonSettings.preferHtml ? (
                <HtmlTextRenderer
                  currentTheme={theme}
                  html={book.descriptionHTML}
                  extraTagsStyles={{
                    p: {
                      fontSize: 14,
                      paddingBottom: 12,
                    },
                    span: {
                      fontSize: 14,
                      paddingBottom: 12,
                    },
                    a: {
                      fontSize: 14,
                      paddingBottom: 12,
                      color: theme.primaryColor,
                      textDecorationLine: 'underline',
                    },
                  }}
                />
              ) : (
                <Text
                  style={[styles.description, { color: theme.textColor }]}
                  numberOfLines={
                    jsonSettings
                      ? jsonSettings.showFullDescription
                        ? 0
                        : 3
                      : 3
                  }
                >
                  {book.description}
                </Text>
              )
            ) : (
              <Text
                style={[styles.description, { color: theme.textColor }]}
                numberOfLines={
                  jsonSettings ? (jsonSettings.showFullDescription ? 0 : 3) : 3
                }
              >
                {book.description}
              </Text>
            ))}

          {summaryTranslated && (
            <TouchableOpacity onPress={() => setShowOriginalSummary(v => !v)} accessibilityRole="button">
              <Text style={[styles.summaryToggle, { color: theme.primaryColor }]}>
                {showOriginalSummary ? t('translation_results_show_translation') : t('translation_results_show_original')}
              </Text>
            </TouchableOpacity>
          )}

          {(showsResult(book.title, translated.title) || summaryTranslated) && (
            <ResultAttribution madeBy={translated.madeBy} style={{ color: theme.secondaryTextColor }} />
          )}

          {showMetadataInCard && (
            <View style={styles.metadata}>
              {showDate ? (
                <View style={styles.metadataRow}>
                  <Icon name="schedule" size={14} color={theme.iconColor} />
                  <Text
                    style={[
                      styles.metadataText,
                      { color: theme.secondaryTextColor },
                    ]}
                  >
                    {t('component_generic_updated', { date: book.lastUpdated })}
                  </Text>
                </View>
              ) : null}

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
                      book.currentChapter + '/' + (book.chapterCount || '?'),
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
      )}

      {isSmall && (
        <TouchableOpacity
          style={[styles.infoButton, { backgroundColor: theme.primaryColor }]}
          onPress={() => setIsMainModalOpen(true)}
        >
          <Icon name="info" size={20} color="white" />
        </TouchableOpacity>
      )}

      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
        work={book}
        theme={theme}
        libraryDAO={libraryDAO}
        workDAO={workDAO}
      />

      <BookDetailsModal
        book={book}
        isOpen={isMainModalOpen}
        onClose={() => setIsMainModalOpen(false)}
        mode={isSmall ? 'full' : 'summary'}
        theme={theme}
        onShowAllTags={() => {
          setIsMainModalOpen(false);
          setIsAllTagsModalOpen(true);
        }}
        openTagSearch={openTagSearch}
      />

      <BookDetailsModal
        book={book}
        isOpen={isAllTagsModalOpen}
        onClose={() => setIsAllTagsModalOpen(false)}
        mode="allTags"
        theme={theme}
        openTagSearch={openTagSearch}
      />
    </TouchableOpacity>
  );
};

// AO3's own rating colours, softened; the letter carries the meaning too.
const RATING_TONES = {
  'General Audiences': { letter: 'G', fill: '#cfe3b4', ink: '#2f4a12' },
  'Teen And Up Audiences': { letter: 'T', fill: '#f6e08a', ink: '#4d3d00' },
  Mature: { letter: 'M', fill: '#f7c79a', ink: '#5e2f05' },
  Explicit: { letter: 'E', fill: '#efb0ab', ink: '#6b1914' },
  default: { letter: '–', fill: '#d9d9de', ink: '#3c4150' },
};

const demo = StyleSheet.create({
  title: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
  author: { fontSize: 14, marginTop: 2 },
  facts: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  rating: { width: 22, height: 22, borderRadius: radius.cell, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  ratingText: { fontSize: 13, fontWeight: '700' },
  factText: { fontSize: 13 },
  summary: { fontSize: 14, lineHeight: 21, marginTop: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tag: { fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' },
  numbers: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  number: { ...mono, fontSize: 11.5 },
  reading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, paddingTop: 12, borderTopWidth: hairline },
  readingText: { fontSize: 13, fontWeight: '600' },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
});

const styles = StyleSheet.create({
  card: {
    padding: 16,
    marginBottom: 16,
    borderRadius: radius.surface,
    borderWidth: hairline,
    flexDirection: 'column',
  },
  smallCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  imageSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  smallImageSection: {
    marginBottom: 0,
    flex: 1,
  },
  imageGrid: {
    marginRight: 16,
    borderRadius: radius.icon,
    overflow: 'hidden',
  },
  imageRow: {
    flexDirection: 'row',
    marginBottom: 0,
  },
  statusImage: {
    resizeMode: 'contain',
    margin: 0,
  },
  titleSection: {
    flex: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 4,
  },
  smallTitle: {
    fontSize: 16,
  },
  author: {
    fontSize: 14,
  },
  smallAuthor: {
    fontSize: 12,
  },
  contentSection: {
    flex: 1,
  },
  tagsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  tagsButtonText: {
    fontSize: 14,
    fontWeight: '500',
    marginLeft: 4,
  },
  summaryToggle: {
    fontSize: 12,
    marginTop: 4,
    marginBottom: 8,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  metadata: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metadataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
    marginBottom: 4,
  },
  metadataText: {
    ...mono,
    fontSize: 11.5,
    marginLeft: 4,
  },
  infoButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusBadge: {
    width:7,
    height:7,
    position: "absolute",
    top: 1,
    right: 1,
    borderRadius: 5,
  }
});

export default BookCard;
