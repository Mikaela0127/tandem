import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { radius } from '../../utils/tokens';

const HistoryHeader = ({
  currentTheme,
  totalCount,
  isFilterActive,
  hasHistory,
  onClearHistory,
  onClearFilter,
  isKudosHistory = false,
}) => {
  const { t } = useTranslation();

  return (
    <View style={styles.header}>
      <View>
        {isKudosHistory ? null : (
          <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
            {t('screen_history_title')}
          </Text>
        )}
        <Text
          style={[styles.subtitle, { color: currentTheme.placeholderColor }]}
        >
          {isFilterActive
            ? totalCount > 1
              ? t('component_history_header_count_filtered_plural', {
                  totalCount: totalCount,
                })
              : t('component_history_header_count_filtered', {
                  totalCount: totalCount,
                })
            : totalCount > 1
            ? t('component_history_header_count_plural', {
                totalCount: totalCount,
              })
            : t('component_history_header_count', { totalCount: totalCount })}
        </Text>
      </View>

      <View style={styles.headerButtons}>
        {isFilterActive && (
          <TouchableOpacity
            style={[
              styles.clearFilterButton,
              { backgroundColor: currentTheme.accentFill },
            ]}
            onPress={onClearFilter}
            accessibilityRole="button"
          >
            <Text style={[styles.clearFilterText, { color: currentTheme.onAccent }]}>
              {t('component_history_header_clear_filter')}
            </Text>
          </TouchableOpacity>
        )}

        {hasHistory && (
          <TouchableOpacity
            style={[
              styles.clearButton,
              { borderColor: currentTheme.primaryColor },
            ]}
            onPress={onClearHistory}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.clearButtonText,
                { color: currentTheme.primaryColor },
              ]}
            >
              {t('component_history_header_clear_history')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 20,
    },
    headerButtons: {
        flexDirection: 'row',
        gap: 8,
    },
    title: {
        fontSize: 24,
        fontWeight: '600',
    },
    subtitle: {
        fontSize: 16,
        marginTop: 8,
    },
    clearFilterButton: {
        borderRadius: radius.controlInner,
        paddingHorizontal: 12,
        paddingVertical: 6,
        justifyContent: 'center',
        alignItems: 'center',
    },
    clearFilterText: {
        fontSize: 12,
        fontWeight: '500',
    },
    clearButton: {
        borderWidth: 1,
        borderRadius: radius.controlInner,
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    clearButtonText: {
        fontSize: 14,
        fontWeight: '500',
    },
});

export default HistoryHeader;