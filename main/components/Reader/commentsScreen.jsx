import {
  ActivityIndicator,
  FlatList,
  Image,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Fragment, useEffect, useRef, useState } from 'react';
import { fetchComments } from '../../web/worksScreen/fetchComments';
import HtmlTextRenderer from '../common/HtmlTextRenderer';
import { getJsonSettings } from '../../storage/jsonSettings';
import { CommentTranslation, stopTranslating } from './CommentTranslation';
import { PanelHeader } from './ReaderPanel';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText } from '../../utils/errorText';
import { column, IS_ANDROID_TABLET, IS_TABLET } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';
import { useTextScale } from '../../utils/windowSize';

export const CommentsScreen = ({
  setCommentsVisible,
  currentTheme,
  singleChapter,
  workOrChapterId,
  setScreens,
  workDAO,
  libraryDAO,
  historyDAO,
  settingsDAO,
  progressDAO,
  kudoHistoryDAO,
  chapterDAO,
  // Beside the text on a tablet, not over the whole window.
  panel = false,
}) => {
  const navigation = useNavigation();

  const [loading, setLoading] = useState(true);
  const [cannotNext, setCannotNext] = useState(true);
  const [step, setStep] = useState('Initializing');
  const [comments, setComments] = useState([]);
  const [preferHTML, setPreferHTML] = useState(false);
  const [minusList, setMinusList] = useState([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(null);
  const fetching = useRef(false);
  const textScale = useTextScale();
  // The SafeAreaView of this page is one on iOS only. On a phone the reader makes the room.
  const { bottom } = useSafeAreaInsets();
  const keptTranslations = useRef(new Map()).current;
  useEffect(() => () => stopTranslating(keptTranslations), [keptTranslations]);

  const { t } = useTranslation();

  useEffect(() => {
    asyncFetchComments();
  }, [singleChapter, workOrChapterId, page]);

  const asyncFetchComments = async () => {
    fetching.current = true;
    try {
      let preferHtml = (await getJsonSettings()).preferHtml;
      setPreferHTML(preferHtml);
      const _comments = await fetchComments(
        setCannotNext,
        setStep,
        preferHtml,
        singleChapter,
        workOrChapterId,
        page,
      );
      setComments(p => [...p, ..._comments]);
      setError(null);
    } catch (err) {
      setError(err);
    }
    fetching.current = false;
    setLoading(false);
  };

  // Asks for the page that failed again; the comments before it stay.
  const retry = () => {
    if (fetching.current) return;
    setError(null);
    setLoading(true);
    asyncFetchComments();
  };

  // The list asks again whenever its length changes, as it does when the error shows: going
  // on from there would leave a page out.
  const loadNextPage = () => {
    if (cannotNext || error || fetching.current) return;
    setPage(p => p + 1);
  };

  const renderAuthorPic = authorImg => {
    let url =
      'https://archiveofourown.org/images/skins/iconsets/default/icon_user.png';
    if (authorImg?.startsWith('https://archiveofourown.org/')) url = authorImg;

    return <Image style={styles.commentPic} src={url} />;
  };

  const handlePress = comment => {
    if (comment.isBanner || comment.isDeleted) return;
    const commentId = comment.id;
    if (minusList.includes(commentId))
      setMinusList(p => p.filter(cId => cId !== commentId));
    else setMinusList(p => [...p, commentId]);
  };

  // A comment is not one element for the screen reader, which would hide the buttons and
  // replies inside it, so its tap is an action of its author's name.
  const foldAction = comment => ({
    accessibilityActions: [
      {
        name: 'fold',
        label: t(minusList.includes(comment.id) ? 'component_comments_expand' : 'component_comments_collapse'),
      },
    ],
    onAccessibilityAction: event => {
      if (event.nativeEvent.actionName === 'fold') handlePress(comment);
    },
  });

  const renderItem = ({ item }) => {
    return <Fragment key={textScale}>{renderComment(item)}</Fragment>;
  };

  const renderComment = (comment, depth = 0) => (
    <TouchableOpacity
      key={comment.id}
      activeOpacity={0.4}
      onPress={() => handlePress(comment)}
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.commentContainer,
        depth > 0 && [styles.reply, { borderColor: currentTheme.borderColor }],
      ]}
    >
      {comment.isBanner ? (
        <View
          style={[
            styles.specialCommentContainer,
            { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor },
          ]}
        >
          <HtmlTextRenderer
            extraTagsStyles={{
              a: { fontSize: 14 },
              p: { color: currentTheme.primaryColor, marginBottom: 0 },
            }}
            html={comment.html}
            currentTheme={currentTheme}
          />
        </View>
      ) : comment.isDeleted ? (
        <View
          style={[
            styles.specialCommentContainer,
            { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor },
          ]}
        >
          <Text
            style={[
              styles.deletedCommentText,
              { color: currentTheme.textColor },
            ]}
          >
            {t('component_comments_deleted')}
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.innerCommentContainer,
            { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor },
          ]}
        >
          {renderAuthorPic(comment.authorImg)}
          <View style={styles.commentTextContainer}>
            {comment.authorIsDeleted ? (
              // On iOS a Text cannot carry the action.
              <View accessible accessibilityRole="text" {...foldAction(comment)}>
                <Text
                  style={[
                    styles.commentAuthor,
                    { color: currentTheme.warningTextColor },
                  ]}
                >
                  {t('component_comments_author_deleted')}
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0}
                onPress={() => {
                  comment.username
                    ? navigation.push('User', {
                        username: comment.username,
                        currentTheme: currentTheme,
                        setScreens: setScreens,
                        onBack: () => navigation.goBack(),
                        settingsDAO: settingsDAO,
                        historyDAO: historyDAO,
                        progressDAO: progressDAO,
                        kudoHistoryDAO: kudoHistoryDAO,
                        libraryDAO: libraryDAO,
                        workDAO: workDAO,
                        chapterDAO: chapterDAO,
                      })
                    : null;
                }}
                accessibilityRole={comment.username ? 'button' : 'text'}
                {...foldAction(comment)}
              >
                <Text
                  style={[
                    styles.commentAuthor,
                    { color: currentTheme.textColor },
                    comment.username
                      ? {
                          borderBottomWidth: hairline,
                          borderBottomColor: currentTheme.textColor,
                        }
                      : {},
                  ]}
                >
                  {comment.author}{' '}
                  {
                    comment.authorIsGuest
                      ? t('component_comments_author_guest')
                      : null /* The "??" operator is sometimes broken */
                  }
                </Text>
              </TouchableOpacity>
            )}
            {minusList.includes(comment.id) ? (
              <Text
                style={[
                  styles.commentAuthor,
                  { color: currentTheme.secondaryTextColor },
                ]}
              >
                {t('component_comments_reduced')}
              </Text>
            ) : (
              <CommentTranslation comment={comment} theme={currentTheme} kept={keptTranslations}>
                {preferHTML ? (
                  <HtmlTextRenderer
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
                      },
                    }}
                    html={comment.html}
                    currentTheme={currentTheme}
                    // The page's and the card's padding, the picture, and a step for each level.
                    tabletInset={106 + depth * 13}
                  />
                ) : (
                  <Text
                    style={[
                      styles.commentContent,
                      { color: currentTheme.textColor },
                    ]}
                  >
                    {comment.text}
                  </Text>
                )}
              </CommentTranslation>
            )}
          </View>
        </View>
      )}
      {/* A reduced comment hides its replies too. */}
      {comment.children.length > 0 && !minusList.includes(comment.id) ? (
        <View style={styles.replies}>
          {comment.children.map(child => renderComment(child, depth + 1))}
        </View>
      ) : null}
    </TouchableOpacity>
  );

  const { text: errorMessage, detail: errorDetail } = errorText(error, t);
  const renderError = () => (
    <View key={textScale} style={styles.centerContainer}>
      <View
        style={[
          styles.errorContainer,
          IS_TABLET && { maxWidth: 480 },
          {
            backgroundColor: currentTheme.cardBackground,
            borderColor: currentTheme.borderColor,
          },
        ]}
      >
        <Text style={[styles.errorTitle, { color: currentTheme.textColor }]} accessibilityRole="header">
          {t('component_comments_error')}
        </Text>
        <Text style={[styles.errorMessage, { color: currentTheme.secondaryTextColor }]}>
          {errorMessage}
        </Text>
        {errorDetail ? (
          <Text style={[styles.errorDetail, { color: currentTheme.secondaryTextColor }]}>{errorDetail}</Text>
        ) : null}
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: currentTheme.accentFill }]}
          onPress={retry}
          accessibilityRole="button"
        >
          <Text style={[styles.retryButtonText, { color: currentTheme.onAccent }]}>{t('general_retry')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const header = panel ? (
    <PanelHeader
      title={t('component_comments_title')}
      onClose={() => setCommentsVisible(false)}
      theme={currentTheme}
    />
  ) : (
    <View key={`header ${textScale}`} style={styles.header}>
      <TouchableOpacity
        onPress={() => setCommentsVisible(false)}
        accessibilityRole="button"
        accessibilityLabel={t('general_back')}
      >
        <Icon name="arrow-back" size={24} color={currentTheme.textColor} />
      </TouchableOpacity>
      <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
        {t('component_comments_title')}
      </Text>
    </View>
  );

  if (loading && comments.length < 1) {
    return (
      <SafeAreaView
        onAccessibilityEscape={() => setCommentsVisible(false)}
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        {header}
        <View key={textScale} style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={currentTheme.primaryColor} />
          <Text style={[styles.loadingText, { color: currentTheme.textColor }]}>
            {t('component_comments_loading')}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (comments.length < 1) {
    return (
      <SafeAreaView
        onAccessibilityEscape={() => setCommentsVisible(false)}
        style={[
          styles.container,
          { backgroundColor: currentTheme.backgroundColor },
        ]}
      >
        {header}
        {error ? (
          renderError()
        ) : (
          <View key={textScale} style={styles.loadingContainer}>
            <Text style={[styles.loadingText, { color: currentTheme.textColor }]}>
              {t('component_comments_none')}
            </Text>
          </View>
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      onAccessibilityEscape={() => setCommentsVisible(false)}
      style={[
        styles.container,
        { backgroundColor: currentTheme.backgroundColor },
      ]}
    >
      {header}
      <FlatList
        onEndReached={loadNextPage}
        onEndReachedThreshold={0.5}
        data={comments}
        renderItem={renderItem}
        contentContainerStyle={[
          styles.commentsContainer,
          column,
          IS_TABLET && styles.commentsColumn,
          IS_ANDROID_TABLET && { paddingBottom: 20 + bottom },
        ]}
        ListFooterComponent={
          error ? renderError() : loading ? (
            <ActivityIndicator size="large" color={currentTheme.primaryColor} />
          ) : cannotNext && (
            <View key={textScale} style={styles.loadingContainer}>
              <Text
                style={[styles.loadingText, { color: currentTheme.textColor }]}
              >
                {t('component_comments_end')}
              </Text>
            </View>
          )
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingBottom: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginLeft: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  errorContainer: {
    padding: 24,
    borderRadius: radius.surface,
    borderWidth: hairline,
    alignItems: 'center',
    maxWidth: '90%',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 8,
  },
  errorDetail: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 8,
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.controlInner,
  },
  retryButtonText: {
    fontWeight: '600',
  },
  loadingStepText: {
    marginTop: 6,
    fontSize: 14,
  },
  commentsContainer: {
    marginTop: 10,
    paddingBottom: 20,
    position: 'absolute',
    width: '100%',
    left: 0,
    flex: 1,
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  // In the flow, since `left: 0` would keep it from being centred.
  commentsColumn: { position: 'relative', flex: 0 },
  commentContainer: {
    flex: 1,
    gap: 8,
  },
  replies: {
    gap: 8,
  },
  // A thin line down the left joins replies to the comment they answer. The step stays
  // small: AO3 threads can go many levels deep.
  reply: {
    borderLeftWidth: hairline,
    marginLeft: 4,
    paddingLeft: 8,
  },
  deletedCommentText: {
    fontSize: 14,
  },
  specialCommentContainer: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  innerCommentContainer: {
    gap: 12,
    borderRadius: radius.surface,
    borderWidth: hairline,
    flex: 1,
    justifyContent: 'flex-start',
    flexDirection: 'row',
    padding: 12,
  },
  commentPic: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
  },
  commentTextContainer: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  commentAuthor: {
    textAlign: 'left',
    fontSize: 15,
    fontWeight: '600',
  },
  commentContent: {
    textAlign: 'left',
    fontSize: 14,
    lineHeight: 20,
  }
});