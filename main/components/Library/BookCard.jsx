import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import BookDetailsModal from './BookDetailsModal';
import QuickActionsModal from './QuickActionsModal';
import { touchedPoint, useCardDialogs } from './CardDialogs';
import HtmlTextRenderer from '../common/HtmlTextRenderer';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { hairline, mono, radius } from '../../utils/tokens';
import { isWorkComplete } from '../../utils/workStatus';
import { chaptersText, hasProfile, kudosText, readingOf, readingText, wordsText } from '../../utils/workFacts';
import FourSquare from '../common/FourSquare';
import TagLine from './TagLine';
import InAppBrowser from '../../utils/inAppBrowser';
import { useSecondaryClick } from '../../utils/keyCommands';
import { IS_TABLET } from '../../utils/tablet';
import { useReading } from './useReading';
import {
  ResultAttribution,
  ResultTitle,
  showsResult,
  useResultTranslation,
} from '../../screens/translation/resultTranslation';

const TAGS_SHOWN = 3;
// The card's padding and border on both sides.
const CARD_INSET = 2 * 16 + 2;

// `cardWidth`: its width where cards stand side by side (WorkList).
const BookCard = ({ book, reading: loadedReading, viewMode, theme, onUpdate, setScreens, libraryDAO, workDAO, settingsDAO, historyDAO, progressDAO, kudoHistoryDAO, openTagSearch, showDate = true, jsonSettings, chapterDAO, cardWidth }) => {
  const navigation = useNavigation();
  // A bookmark can be of a series, or of a work outside AO3. Without the number of a work the card has only the page
  // of that on AO3 to open: no details, no menu, no place in it.
  const isWork = !!book.id;

  const [isMainModalOpen, setIsMainModalOpen] = useState(false);
  const [isAllTagsModalOpen, setIsAllTagsModalOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [badgeColor, setBadgeColor] = useState();

  // In a list of a tablet the list has them (CardDialogs).
  const card = useRef(null);
  const dialogs = useCardDialogs(book.id, card);
  const openDialog = (kind, event) => {
    if (dialogs) {
      const anchorRef = touchedPoint(() => dialogs.cards.get(book.id), event);
      dialogs.open({ kind, anchorRef, book, libraryDAO, workDAO, openTagSearch });
    } else if (kind === 'details') setIsMainModalOpen(true);
    else setIsQuickActionsOpen(true);
  };

  const menuId = useSecondaryClick(event => isWork && openDialog('quickActions', event));

  useEffect(() => {
    if (!isWork || !jsonSettings?.showStatusBadge) {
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

  }, [isWork, book.id, chapterDAO, jsonSettings, progressDAO, theme.statusBadge.clicked, theme.statusBadge.finished, theme.statusBadge.started, workDAO]);

  const isSmall = viewMode === 'small';
  const isMed = viewMode === 'med';
  const isFull = viewMode === 'full';

  const showDescriptionInCard = isFull;

  const { t } = useTranslation();
  // "Translate search results": the title always, the summary while it is shown.
  const translated = useResultTranslation(book, { summary: showDescriptionInCard && !!book.description });
  const [showOriginalSummary, setShowOriginalSummary] = useState(false);
  const summaryTranslated = showDescriptionInCard && showsResult(book.description, translated.summary);
  // Another work in this card starts with its translation again.
  useEffect(() => setShowOriginalSummary(false), [book.id]);

  const reading = readingOf(useReading(book.id, progressDAO, loadedReading), book);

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

  function openPage() {
    if (!book.address) return;
    InAppBrowser.open(book.address, {
      // Android
      showTitle: true,
      toolbarColor: theme.backgroundColor,
      enableUrlBarHiding: true,
      enableDefaultShare: true,
      forceCloseOnRedirection: false,
      // iOS
      dismissButtonStyle: 'close',
      preferredBarTintColor: theme.backgroundColor,
      preferredControlTintColor: theme.textColor,
    });
  }

  const profile = hasProfile(book.author);
  function openAuthor() {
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
  }

  // The card is one element for VoiceOver, which reads its text and offers the buttons in
  // it as actions. accessibilityElementsHidden (iOS only) keeps the captions of those
  // buttons out of that text; TalkBack still stops at each button.
  const accessibilityActions = [
    ...(isWork
      ? [
          { name: 'details', label: t('screen_work_more_info') },
          { name: 'quickActions', label: t('component_book_card_quick_actions') },
        ]
      : []),
    ...(profile ? [{ name: 'author', label: `${t('screen_user_profile_title')}: ${book.author}` }] : []),
    ...(summaryTranslated
      ? [
          {
            name: 'toggleOriginal',
            label: showOriginalSummary
              ? t('translation_results_show_translation')
              : t('translation_results_show_original'),
          },
        ]
      : []),
  ];

  function handleAccessibilityAction(event) {
    switch (event.nativeEvent.actionName) {
      case 'details':
        openDialog('details');
        break;
      case 'quickActions':
        openDialog('quickActions');
        break;
      case 'author':
        openAuthor();
        break;
      case 'toggleOriginal':
        setShowOriginalSummary(v => !v);
        break;
    }
  }

  // The badge says it by colour alone. The larger cards also have the reading row, which
  // says it better.
  const badgeText = () => {
    if (!reading) return t('component_book_card_opened');
    return isSmall ? readingText(reading, isWorkComplete(book), t) : '';
  };

  const language = !isSmall && book.language && book.language !== 'Unknown' ? ` · ${book.language}` : '';
  const byline = t('screen_work_by_author', { author: book.author }) + language;
  const bylineStyle = [styles.author, { color: theme.secondaryTextColor }, isSmall && styles.smallAuthor];

  // AO3's four-square of rating, category, warnings and status, with title and author.
  const header = (
    <View style={[styles.imageSection, isSmall && styles.smallImageSection]}>
      {badgeColor && (
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: badgeColor },
          ]}
          accessibilityLabel={badgeText()}
        />
      )}
      <FourSquare work={book} size={isSmall ? 50 : 75} theme={theme} style={styles.fourSquare} />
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
        {profile ? (
          <TouchableOpacity style={styles.authorButton} onPress={openAuthor} accessibilityRole="button">
            <Text style={bylineStyle}>{byline}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={bylineStyle}>{byline}</Text>
        )}
      </View>
    </View>
  );

  const wholeSummary = !!jsonSettings?.showFullDescription;
  const summaryLines = wholeSummary ? 0 : 3;
  const summary = showDescriptionInCard && (
    <>
      {summaryTranslated && !showOriginalSummary ? (
        <Text style={[styles.description, { color: theme.textColor }]} numberOfLines={summaryLines}>
          {translated.summary}
        </Text>
      ) : !book.description ? null : wholeSummary && jsonSettings.preferHtml ? (
        <HtmlTextRenderer
          currentTheme={theme}
          html={book.descriptionHTML}
          contentWidth={cardWidth && cardWidth - CARD_INSET}
          extraTagsStyles={{
            p: { fontSize: 14, paddingBottom: 12 },
            span: { fontSize: 14, paddingBottom: 12 },
            a: {
              fontSize: 14,
              paddingBottom: 12,
              color: theme.primaryColor,
              textDecorationLine: 'underline',
            },
          }}
        />
      ) : (
        <Text style={[styles.description, { color: theme.textColor }]} numberOfLines={summaryLines}>
          {book.description}
        </Text>
      )}
      {summaryTranslated && (
        <TouchableOpacity
          onPress={() => setShowOriginalSummary(v => !v)}
          accessibilityRole="button"
          accessibilityElementsHidden
        >
          <Text style={[styles.summaryToggle, { color: theme.primaryColor }]}>
            {showOriginalSummary ? t('translation_results_show_translation') : t('translation_results_show_original')}
          </Text>
        </TouchableOpacity>
      )}
    </>
  );

  // The first tags as AO3 orders them, in the original: translating them for every card
  // would send far more to the provider. The sheet they open translates them.
  const tags = isFull ? (book.tags ?? []).map(tag => (typeof tag === 'string' ? tag : tag.name)) : [];
  const chip = (text, color, key) => (
    <Text
      key={key}
      numberOfLines={tags.length ? 1 : 0}
      style={[styles.tag, { backgroundColor: theme.tagBackground, color }]}
    >
      {text}
    </Text>
  );
  const tagsCaption = t(isMed ? 'component_book_card_show_more_button_med' : 'component_book_card_show_more_button');
  // The same as the chips say, with "+2" in words.
  const tagsLabel = [
    ...tags.slice(0, TAGS_SHOWN),
    tags.length > TAGS_SHOWN && t('component_book_card_more_tags', { number: tags.length - TAGS_SHOWN }),
  ]
    .filter(Boolean)
    .join(', ');
  const chips = tags.length === 0 ? (
    chip(tagsCaption, theme.tagTextColor)
  ) : IS_TABLET ? (
    <TagLine tags={tags} theme={theme} />
  ) : (
    <>
      {tags.slice(0, TAGS_SHOWN).map((tag, i) => chip(tag, theme.tagTextColor, i))}
      {tags.length > TAGS_SHOWN && chip(`+${tags.length - TAGS_SHOWN}`, theme.secondaryTextColor)}
    </>
  );
  const tagRow = isWork ? (
    <TouchableOpacity
      style={styles.tags}
      onPress={() => openDialog('details')}
      // The menu of the card, wherever it is held.
      onLongPress={dialogs ? event => openDialog('quickActions', event) : undefined}
      accessibilityRole="button"
      accessibilityLabel={tagsLabel || tagsCaption}
      accessibilityElementsHidden={tags.length === 0}
    >
      {chips}
    </TouchableOpacity>
  ) : (
    tags.length > 0 && (
      <View style={styles.tags} accessibilityLabel={tagsLabel}>
        {chips}
      </View>
    )
  );

  // A number stays with its unit, and the date goes under the line when both do not fit.
  const factsText = [wordsText(book, t), chaptersText(book, t), kudosText(book.likes, t)]
    .map(text => text.replace(/ /g, '\u00a0'))
    .join(' · ');
  const facts = (
    <View style={styles.facts}>
      <Text style={[styles.fact, { color: theme.secondaryTextColor }]}>{factsText}</Text>
      {showDate && (
        <Text style={[styles.fact, { color: theme.secondaryTextColor }]}>{book.lastUpdated}</Text>
      )}
    </View>
  );

  // The label names the chapter, the bar the place in the whole work.
  const readingRow = reading && (
    <View style={[styles.reading, { borderTopColor: theme.borderColor }]}>
      <Text
        style={[
          styles.readingText,
          { color: reading.finished ? theme.secondaryTextColor : theme.primaryColor },
        ]}
      >
        {readingText(reading, isWorkComplete(book), t)}
      </Text>
      {!reading.finished && (
        <View style={[styles.track, { backgroundColor: theme.inputBackground }]}>
          <View
            style={[
              styles.bar,
              {
                backgroundColor: theme.accentFill,
                width: `${(100 * (reading.index + reading.progress)) / reading.total}%`,
              },
            ]}
          />
        </View>
      )}
    </View>
  );

  return (
    <TouchableOpacity
      ref={card}
      nativeID={menuId}
      onPress={isWork ? handleClick : openPage}
      onLongPress={isWork ? event => openDialog('quickActions', event) : undefined}
      activeOpacity={0.7}
      accessibilityRole={isWork ? 'button' : 'link'}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={handleAccessibilityAction}
      style={[
        styles.card,
        { backgroundColor: theme.cardBackground, borderColor: theme.borderColor },
        isSmall && styles.smallCard,
        cardWidth && styles.inRow,
      ]}
    >
      {header}

      {isSmall ? isWork && (
        <TouchableOpacity
          style={[styles.infoButton, { backgroundColor: theme.buttonBackground }]}
          onPress={() => openDialog('details')}
          accessibilityRole="button"
          accessibilityLabel={`${t('screen_work_more_info')} ${book.title}`}
          accessibilityElementsHidden
        >
          <Icon name="info-outline" size={20} color={theme.iconColor} />
        </TouchableOpacity>
      ) : (
        <>
          {summary}
          {(showsResult(book.title, translated.title) || summaryTranslated) && (
            <ResultAttribution
              madeBy={translated.madeBy}
              style={[styles.attribution, { color: theme.secondaryTextColor }]}
            />
          )}
          {tagRow}
          {cardWidth ? <View style={styles.spare} /> : null}
          {facts}
          {readingRow}
        </>
      )}

      {dialogs || !isWork ? null : (
        <>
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
        </>
      )}
    </TouchableOpacity>
  );
};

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
  // Beside other cards: as tall as the tallest, with the numbers at the bottom.
  inRow: { flexGrow: 1 },
  spare: { flexGrow: 1 },
  imageSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  smallImageSection: {
    marginBottom: 0,
    flex: 1,
  },
  fourSquare: {
    marginRight: 16,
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
  // As wide as its text: a tap beside the name opens the work.
  authorButton: {
    alignSelf: 'flex-start',
  },
  author: {
    fontSize: 14,
  },
  smallAuthor: {
    fontSize: 12,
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
  attribution: { marginTop: 0, marginBottom: 8 },
  // Not stretched, here and in `facts`: Android would measure each text again at its rounded
  // width, where it can need a second line that the row has no room for.
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 6 },
  tag: {
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
    maxWidth: '100%',
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 2,
    marginTop: 12,
  },
  fact: { ...mono, fontSize: 11.5 },
  reading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: hairline,
  },
  readingText: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  track: { flex: 1, minWidth: 60, height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  bar: { height: 6, borderRadius: radius.pill },
  infoButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusBadge: {
    width:7,
    height:7,
    position: "absolute",
    top: 1,
    right: 1,
    borderRadius: radius.pill,
  }
});

export default BookCard;
