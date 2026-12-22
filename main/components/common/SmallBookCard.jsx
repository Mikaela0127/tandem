import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { ResultAttribution, ResultTitle, showsResult, useResultTranslation } from '../../screens/translation/resultTranslation';
import { hairline, radius } from '../../utils/tokens';
import FourSquare from './FourSquare';

const UpdateBookCard = ({ work, theme, onPress }) => {
  const { t } = useTranslation();
  const translated = useResultTranslation(work);

  if (!work) {
    return (
      <View style={[styles.card, { backgroundColor: theme.cardBackground, borderColor: theme.borderColor }]}>
        <Text style={[styles.loadingText, { color: theme.secondaryTextColor }]}>{t("general_loading")}</Text>
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <View style={[styles.content, {backgroundColor: theme.cardBackground}]}>
        <FourSquare work={work} size={30} theme={theme} borderRadius={radius.cell} style={styles.fourSquare} />

        {/* Title and metadata */}
        <View style={styles.textContent}>
          <ResultTitle
            original={work.title}
            translation={translated.title}
            style={[styles.title, { color: theme.textColor }]}
            numberOfLines={2}
          />
          <Text style={[styles.chapter, { color: theme.primaryColor }]}>
            {t("component_update_work_card_author", { author: work.author })}
          </Text>
          {showsResult(work.title, translated.title) && (
            <ResultAttribution madeBy={translated.madeBy} style={{ color: theme.secondaryTextColor }} />
          )}
        </View>
        <Icon
          name="chevron-right"
          size={16}
          color={theme.iconColor}
        />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: radius.surface,
    borderWidth: hairline,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    paddingStart: 12,
    paddingEnd: 12
  },
  fourSquare: {
    marginRight: 12,
  },
  textContent: {
    flex: 1,
  },
  title: {
    fontSize: 15,
  },
  chapter: {
    fontSize: 13,
    fontWeight: '500',
  },
  loadingText: {
    fontSize: 14,
  },
});

export default UpdateBookCard;