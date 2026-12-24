import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import Popover from '../common/Popover';
import { MenuRow, MenuTitle } from '../common/MenuRow';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { useDialogInsets } from '../../utils/dialogInsets';
import { IS_TABLET } from '../../utils/tablet';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';

const CategorySelectionModal = ({
  visible,
  categories,
  onSelect,
  onCancel,
  // The button that opened it: beside this on a tablet, on a phone from the bottom.
  anchorRef,
  theme,
  title,
}) => {
  const { t } = useTranslation();
  const { bottom, left, right } = useDialogInsets();
  const paddingBottom = Math.max(12, bottom);

  if (IS_TABLET && anchorRef) {
    return (
      <Popover visible={visible} onClose={onCancel} anchorRef={anchorRef} width={300} theme={theme}>
        <View style={styles.menu}>
          <MenuTitle theme={theme}>{title}</MenuTitle>
          {categories.map((category, index) => (
            <MenuRow key={`${category}-${index}`} label={category} theme={theme} onPress={() => onSelect(category)} />
          ))}
        </View>
      </Popover>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View
          style={[
            styles.container,
            { backgroundColor: theme.cardBackground, borderColor: theme.borderColor, paddingLeft: left, paddingRight: right },
          ]}
          onAccessibilityEscape={onCancel}
        >
          <View
            style={[styles.header, { borderBottomColor: theme.borderColor }]}
          >
            <Text style={[styles.title, { color: theme.textColor }]} accessibilityRole="header">
              {title}
            </Text>
            <TouchableOpacity
              onPress={onCancel}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel={t('general_close')}
            >
              <Icon name="close" size={24} color={theme.textColor} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={false}
          >
            {categories.map((category, index) => (
              <TouchableOpacity
                key={`${category}-${index}`}
                style={[
                  styles.categoryItem,
                  { borderBottomColor: theme.borderColor },
                  index === categories.length - 1 && { borderBottomWidth: 0 },
                ]}
                onPress={() => onSelect(category)}
                accessibilityRole="button"
              >
                <Text style={[styles.categoryText, { color: theme.textColor }]}>
                  {category}
                </Text>
                <Icon
                  name="chevron-right"
                  size={24}
                  color={theme.secondaryTextColor}
                />
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View
            style={[
              styles.footer,
              { borderTopColor: theme.borderColor, paddingBottom },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.cancelButton,
                { backgroundColor: theme.inputBackground },
              ]}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text
                style={[styles.cancelButtonText, { color: theme.primaryColor }]}
              >
                {t('general_cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  menu: { paddingVertical: 4 },
  overlay: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'flex-end',
  },
  container: {
    borderTopLeftRadius: radius.surface,
    borderTopRightRadius: radius.surface,
    borderWidth: hairline,
    ...dialogShadow,
    maxHeight: '70%',
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: hairline,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  closeButton: {
    padding: 8,
  },
  content: {
    flexGrow: 0,
  },
  contentContainer: {
    paddingVertical: 8,
  },
  categoryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: hairline,
  },
  categoryText: {
    flex: 1,
    marginRight: 12,
    fontSize: 16,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: hairline,
  },
  cancelButton: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.controlInner,
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
});

export default CategorySelectionModal;