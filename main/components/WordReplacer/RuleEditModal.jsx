import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import MCIcon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import { useDialogInsets } from '../../utils/dialogInsets';
import { useFieldInView } from '../../utils/fieldInView';
import { IS_TABLET } from '../../utils/tablet';
import { useTextScale } from '../../utils/windowSize';
import {
  backdropColor,
  dialogShadow,
  hairline,
  radius,
} from '../../utils/tokens';

const RuleEditModal = ({ visible, currentTheme, rule, onClose, onSave }) => {
  const { t } = useTranslation();
  const { top, bottom, left, right } = useDialogInsets();
  const margins = {
    marginTop: Math.max(16, top),
    marginBottom: Math.max(16, bottom),
    marginLeft: Math.max(16, left),
    marginRight: Math.max(16, right),
  };
  const textScale = useTextScale();
  const { scroll, field } = useFieldInView();

  const [title, setTitle] = useState('');
  const [match, setMatch] = useState('');
  const [replace, setReplace] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);

  useEffect(() => {
    if (visible && rule) {
      setTitle(rule.title ?? '');
      setMatch(rule.match ?? '');
      setReplace(rule.replace ?? '');
      setCaseSensitive(!!rule.caseSensitive);
      setUseRegex(!!rule.useRegex);
    }
  }, [visible, rule]);

  function handleModalOverlayPress() {
    onClose();
  }

  function handleSave() {
    onSave({
      ...rule,
      title,
      match,
      replace,
      caseSensitive,
      useRegex,
    });
  }

  const activeIconColor = currentTheme?.onAccent;
  const inactiveIconColor = currentTheme?.placeholderColor;

  return (
    <Modal visible={visible} transparent={true} onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={handleModalOverlayPress} accessible={false} importantForAccessibility="no">
        <KeyboardAvoidingView
          behavior="padding"
          style={[
            styles.modalOverlay,
            IS_TABLET && { paddingLeft: margins.marginLeft, paddingRight: margins.marginRight },
          ]}
          onAccessibilityEscape={onClose}
        >
          <TouchableWithoutFeedback onPress={() => {}} accessible={false} importantForAccessibility="no">
            <View
              key={textScale}
              style={[
                styles.basContainer,
                { backgroundColor: currentTheme?.cardBackground },
                margins,
                IS_TABLET && styles.tabletContainer,
              ]}
            >
              <ScrollView
                {...scroll}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.modalContent}
                style={[
                  styles.modalContainer,
                  {
                    backgroundColor: currentTheme?.cardBackground,
                    borderColor: currentTheme?.borderColor,
                  },
                ]}
              >
                <View style={styles.modalHeader}>
                  <Text
                    style={[
                      styles.modalTitle,
                      { color: currentTheme?.textColor },
                    ]}
                    accessibilityRole="header"
                  >
                    {t('component_rule_edit_header')}
                  </Text>
                  <TouchableOpacity
                    style={styles.closeButton}
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel={t('general_close')}
                  >
                    <Icon
                      name="close"
                      size={24}
                      color={currentTheme?.placeholderColor}
                    />
                  </TouchableOpacity>
                </View>

                <View style={styles.toggleRow}>
                  <TouchableOpacity
                    style={[
                      styles.toggleButton,
                      {
                        borderColor: currentTheme?.borderColor,
                        backgroundColor: caseSensitive
                          ? currentTheme?.accentFill
                          : 'transparent',
                      },
                    ]}
                    onPress={() => setCaseSensitive(!caseSensitive)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: caseSensitive }}
                    accessibilityLabel={t('component_rule_edit_case_sensitive')}
                  >
                    <MCIcon
                      name="format-letter-case"
                      size={18}
                      color={
                        caseSensitive ? activeIconColor : inactiveIconColor
                      }
                    />
                    <Text
                      style={[
                        styles.toggleButtonText,
                        {
                          color: caseSensitive
                            ? activeIconColor
                            : currentTheme?.textColor,
                        },
                      ]}
                    >
                      {t('component_rule_edit_case_sensitive_label')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.toggleButton,
                      {
                        borderColor: currentTheme?.borderColor,
                        backgroundColor: useRegex
                          ? currentTheme?.accentFill
                          : 'transparent',
                      },
                    ]}
                    onPress={() => setUseRegex(!useRegex)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: useRegex }}
                    accessibilityLabel={t('component_rule_edit_regex')}
                  >
                    <MCIcon
                      name="regex"
                      size={18}
                      color={useRegex ? activeIconColor : inactiveIconColor}
                    />
                    <Text
                      style={[
                        styles.toggleButtonText,
                        {
                          color: useRegex
                            ? activeIconColor
                            : currentTheme?.textColor,
                        },
                      ]}
                    >
                      {t('component_rule_edit_regex_label')}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text
                  style={[
                    styles.fieldLabel,
                    { color: currentTheme?.textColor, marginTop: 16 },
                  ]}
                >
                  {t('component_rule_edit_title_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: currentTheme?.textColor,
                      borderColor: currentTheme?.borderColor,
                      backgroundColor: currentTheme?.inputBackground,
                    },
                  ]}
                  {...field('title')}
                  value={title}
                  onChangeText={setTitle}
                  accessibilityLabel={t('component_rule_edit_title_label')}
                  placeholder={t('component_rule_edit_title_placeholder')}
                  placeholderTextColor={currentTheme?.placeholderColor}
                  autoFocus
                />

                <Text
                  style={[
                    styles.fieldLabel,
                    { color: currentTheme?.textColor, marginTop: 16 },
                  ]}
                >
                  {t('component_rule_edit_match_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: currentTheme?.textColor,
                      borderColor: currentTheme?.borderColor,
                      backgroundColor: currentTheme?.inputBackground,
                    },
                  ]}
                  {...field('match')}
                  value={match}
                  onChangeText={setMatch}
                  accessibilityLabel={t('component_rule_edit_match_label')}
                  placeholder={t('component_rule_edit_match_placeholder')}
                  placeholderTextColor={currentTheme?.placeholderColor}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <Text
                  style={[
                    styles.fieldLabel,
                    { color: currentTheme?.textColor, marginTop: 16 },
                  ]}
                >
                  {t('component_rule_edit_replace_label')}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      color: currentTheme?.textColor,
                      borderColor: currentTheme?.borderColor,
                      backgroundColor: currentTheme?.inputBackground,
                    },
                  ]}
                  {...field('replace')}
                  value={replace}
                  onChangeText={setReplace}
                  accessibilityLabel={t('component_rule_edit_replace_label')}
                  placeholder={t('component_rule_edit_replace_placeholder')}
                  placeholderTextColor={currentTheme?.placeholderColor}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={[
                      styles.modalButton,
                      { borderColor: currentTheme?.placeholderColor },
                    ]}
                    onPress={onClose}
                    accessibilityRole="button"
                  >
                    <Text
                      style={[
                        styles.modalButtonText,
                        { color: currentTheme?.placeholderColor },
                      ]}
                    >
                      {t('general_cancel')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modalButton,
                      styles.applyButton,
                      {
                        backgroundColor: currentTheme?.accentFill,
                        borderColor: currentTheme?.accentFill,
                      },
                    ]}
                    onPress={handleSave}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.modalButtonText, { color: currentTheme?.onAccent }]}>
                      {t('general_save')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: backdropColor,
    justifyContent: 'center',
  },
  // As high as its content, within what the keyboard leaves.
  basContainer: {
    flexShrink: 1,
    borderRadius: radius.surface,
    ...dialogShadow,
  },
  // The overlay has the side margins here: beside a width of 100% they would not fit.
  tabletContainer: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    marginLeft: 0,
    marginRight: 0,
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
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  closeButton: {
    padding: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 12,
  },
  toggleButton: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    height: 40,
    borderRadius: radius.controlInner,
    borderWidth: 1,
  },
  toggleButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    fontSize: 16,
    padding: 10,
    borderRadius: radius.controlInner,
    borderWidth: hairline,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 8,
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

export default RuleEditModal;
