import React, { useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import { Calendar } from 'react-native-calendars';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { setCalendarLanguage } from './calendarLanguage';
import { useDialogInsets } from '../../utils/dialogInsets';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';

const CalendarModal = ({
                           visible,
                           currentTheme,
                           dateRange,
                           readingDates,
                           onClose,
                           onDateRangeChange,
                           onApplyFilter,
                       }) => {
    const [selectedDates, setSelectedDates] = useState({});
    const { top, bottom } = useDialogInsets();

    // The calendar reads its colours only when it is made, so a theme change makes a new
    // one, in the month that was on screen.
    const monthRef = useRef(undefined);
    useEffect(() => {
        if (!visible) monthRef.current = undefined;
    }, [visible]);

    const { t, i18n } = useTranslation();
    const monthFormat = setCalendarLanguage(i18n.language, t('screen_update_today'));

    const handleCalendarDayPress = (day) => {
        const dateString = day.dateString;

        if (!dateRange.start || (dateRange.start && dateRange.end)) {
            const newDateRange = { start: dateString, end: null };
            onDateRangeChange(newDateRange);
            setSelectedDates({
                [dateString]: { selected: true, startingDay: true }
            });
        } else if (dateRange.start && !dateRange.end) {
            const start = new Date(dateRange.start);
            const end = new Date(dateString);

            if (end < start) {
                const newDateRange = { start: dateString, end: dateRange.start };
                onDateRangeChange(newDateRange);
                setSelectedDates(getDateRangeSelection(dateString, dateRange.start));
            } else {
                const newDateRange = { start: dateRange.start, end: dateString };
                onDateRangeChange(newDateRange);
                setSelectedDates(getDateRangeSelection(dateRange.start, dateString));
            }
        }
    };

    const getDateRangeSelection = (startDate, endDate) => {
        const start = new Date(startDate);
        const end = new Date(endDate);
        const dates = {};

        const current = new Date(start);
        while (current <= end) {
            const dateString = current.toISOString().split('T')[0];
            dates[dateString] = {
                selected: true,
                startingDay: dateString === startDate,
                endingDay: dateString === endDate,
            };
            current.setDate(current.getDate() + 1);
        }

        return dates;
    };

    const getCalendarMarkedDates = () => {
        const marked = {};
        Object.entries(selectedDates).forEach(([date, selection]) => {
            marked[date] = { ...selection, color: currentTheme.accentFill };
        });

        readingDates.forEach(date => {
            if (!marked[date]) {
                marked[date] = {
                    marked: true,
                    dotColor: currentTheme.primaryColor,
                    selectedColor: currentTheme.accentFill
                };
            } else {
                marked[date] = {
                    ...marked[date],
                    marked: true,
                    dotColor: currentTheme.onAccent
                };
            }
        });

        // Read aloud after the date; without it the package adds its own English.
        Object.values(marked).forEach(day => {
            day.accessibilityLabel = [
                day.selected && t('component_calendar_day_selected'),
                day.startingDay && t('component_calendar_day_start'),
                day.endingDay && t('component_calendar_day_end'),
                day.marked && t('component_calendar_day_read'),
            ].filter(Boolean).join(', ');
        });

        return marked;
    };

    const handleClearSelection = () => {
        onDateRangeChange({ start: null, end: null });
        setSelectedDates({});
    };

    const handleModalOverlayPress = () => {
        onClose();
    };

    return (
        <Modal
            visible={visible}
            transparent={true}
            onRequestClose={onClose}
        >
            <TouchableWithoutFeedback onPress={handleModalOverlayPress} accessible={false} importantForAccessibility="no">
                <View
                  style={[styles.modalOverlay, { paddingTop: Math.max(16, top), paddingBottom: Math.max(16, bottom) }]}
                  onAccessibilityEscape={onClose}>
                    <TouchableWithoutFeedback onPress={() => {}} accessible={false} importantForAccessibility="no">
                      <View style={[styles.basContainer, { backgroundColor: currentTheme.cardBackground }]}>
                        <ScrollView contentContainerStyle={styles.modalContent} style={[styles.modalContainer, { backgroundColor: currentTheme.cardBackground, borderColor: currentTheme.borderColor }]}>
                          <View style={styles.modalHeader}>
                            <Text style={[styles.modalTitle, { color: currentTheme.textColor }]} accessibilityRole="header">
                              {t("component_calendar_title")}
                            </Text>
                            <TouchableOpacity
                              style={styles.closeButton}
                              onPress={onClose}
                              accessibilityRole="button"
                              accessibilityLabel={t('general_close')}
                            >
                              <Icon name="close" size={24} color={currentTheme.placeholderColor} />
                            </TouchableOpacity>
                          </View>

                          <Text style={[styles.modalSubtitle, { color: currentTheme.placeholderColor }]}>
                            {dateRange.start && dateRange.end
                              ? t("component_calendar_sub_start_end", { start: dateRange.start, end: dateRange.end })
                              : dateRange.start
                                ? t("component_calendar_sub_start", { start: dateRange.start })
                                : t("component_calendar_sub")
                            }
                          </Text>

                          <Calendar
                            key={`${currentTheme.name} ${i18n.language}`}
                            monthFormat={monthFormat}
                            current={monthRef.current}
                            onMonthChange={month => {
                              monthRef.current = month.dateString;
                            }}
                            onDayPress={handleCalendarDayPress}
                            markedDates={getCalendarMarkedDates()}
                            markingType="period"
                            theme={{
                              backgroundColor: currentTheme.cardBackground,
                              calendarBackground: currentTheme.cardBackground,
                              textSectionTitleColor: currentTheme.textColor,
                              selectedDayBackgroundColor: currentTheme.accentFill,
                              selectedDayTextColor: currentTheme.onAccent,
                              todayTextColor: currentTheme.primaryColor,
                              dayTextColor: currentTheme.textColor,
                              textDisabledColor: currentTheme.placeholderColor,
                              dotColor: currentTheme.primaryColor,
                              selectedDotColor: currentTheme.onAccent,
                              arrowColor: currentTheme.primaryColor,
                              monthTextColor: currentTheme.textColor,
                              indicatorColor: currentTheme.primaryColor,
                              textDayFontWeight: '300',
                              textMonthFontWeight: '600',
                              textDayHeaderFontWeight: '300',
                              textDayFontSize: 16,
                              textMonthFontSize: 16,
                              textDayHeaderFontSize: 13
                            }}
                          />

                          <View style={styles.modalButtons}>
                            <TouchableOpacity
                              style={[styles.modalButton, { borderColor: currentTheme.placeholderColor }]}
                              onPress={handleClearSelection}
                              accessibilityRole="button"
                            >
                              <Text style={[styles.modalButtonText, { color: currentTheme.placeholderColor }]}>
                                {t("component_calendar_clear")}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[
                                styles.modalButton,
                                styles.applyButton,
                                {
                                  backgroundColor: currentTheme.accentFill,
                                  borderColor: currentTheme.accentFill
                                }
                              ]}
                              onPress={onApplyFilter}
                              accessibilityRole="button"
                            >
                              <Text style={[styles.modalButtonText, { color: currentTheme.onAccent }]}>
                                {dateRange.start ? t("component_calendar_apply") : t("component_calendar_show_all")}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </ScrollView>
                      </View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 16,
        backgroundColor: backdropColor,
    },
    basContainer: {
      width: '100%',
      maxWidth: 480,
      flexShrink: 1,
      borderRadius: radius.surface,
      ...dialogShadow,
    },
    modalContainer: {
        flexGrow: 0,
        borderRadius: radius.surface,
        borderWidth: hairline,
    },
    modalContent: {
        padding: 16,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '600',
    },
    closeButton: {
        padding: 8,
    },
    modalSubtitle: {
        fontSize: 14,
        marginBottom: 16,
        textAlign: 'center',
    },
    modalButtons: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 16,
        gap: 12,
    },
    modalButton: {
        flex: 1,
        borderWidth: 1,
        borderRadius: radius.controlInner,
        paddingVertical: 12,
        paddingHorizontal: 16,
        alignItems: 'center',
    },
    applyButton: {
        borderWidth: 0,
    },
    modalButtonText: {
        fontSize: 16,
        fontWeight: '500',
    },
});

export default CalendarModal;