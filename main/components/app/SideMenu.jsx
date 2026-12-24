import React from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from '../common/AppModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { co3Version } from '../../constant';
import { useTranslation } from 'react-i18next';
import DisplayOptions from './DisplayOptions';
import { useDialogInsets } from '../../utils/dialogInsets';
import {
  backdropColor,
  dialogShadow,
  hairline,
  radius,
} from '../../utils/tokens';
import { bottomSheet } from '../../utils/tablet';

const SideMenu = ({
  isOpen,
  onClose,
  theme,
  setTheme,
  isIncognitoMode,
  toggleIncognitoMode,
  viewMode,
  setViewMode,
  currentTheme,
}) => {
  const { t } = useTranslation();
  const { left, right } = useDialogInsets();

  return (
    <Modal
      visible={isOpen}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlayContainer}>
        <Pressable style={styles.backdrop} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View style={styles.menuLayout} pointerEvents="box-none">
          <View
            style={[
              styles.sideMenu,
              bottomSheet,
              {
                backgroundColor: currentTheme.cardBackground,
                borderColor: currentTheme.borderColor,
                paddingLeft: left,
                paddingRight: right,
              },
            ]}
            onAccessibilityEscape={onClose}
          >
            <View
              style={[
                styles.header,
                { borderBottomColor: currentTheme.borderColor },
              ]}
            >
              <Text style={[styles.title, { color: currentTheme.textColor }]} accessibilityRole="header">
                {t('component_side_menu_title')}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('general_close')}
              >
                <Icon name="close" size={24} color={currentTheme.iconColor} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.content}
              contentContainerStyle={styles.contentContainer}
              showsVerticalScrollIndicator={false}
            >
              <DisplayOptions
                theme={theme}
                setTheme={setTheme}
                isIncognitoMode={isIncognitoMode}
                toggleIncognitoMode={toggleIncognitoMode}
                viewMode={viewMode}
                setViewMode={setViewMode}
                currentTheme={currentTheme}
              />
            </ScrollView>

            <View
              style={[
                styles.footer,
                { borderTopColor: currentTheme.borderColor },
              ]}
            >
              <View style={styles.supportSection}>
                <View style={styles.supportContainer}>
                  <TouchableOpacity
                    style={[
                      styles.supportButton,
                      { backgroundColor: currentTheme.accentFill },
                    ]}
                    onPress={() =>
                      Linking.openURL('https://archiveofourown.org/donate')
                    }
                    accessibilityRole="link"
                  >
                    <Text
                      style={[
                        styles.supportButtonText,
                        { color: currentTheme.onAccent },
                      ]}
                    >
                      {t('component_side_menu_donate_ao3')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              <Text
                style={[
                  styles.version,
                  { color: currentTheme.secondaryTextColor },
                ]}
              >
                {t('screen_about_version', { co3Version: co3Version })}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlayContainer: {
    flex: 1,
    position: 'relative',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: backdropColor,
  },
  menuLayout: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sideMenu: {
    width: '100%',
    maxHeight: '90%',
    borderTopLeftRadius: radius.surface,
    borderTopRightRadius: radius.surface,
    borderWidth: hairline,
    borderBottomWidth: 0,
    ...dialogShadow,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: hairline,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
  },
  content: {
    flexGrow: 0,
  },
  contentContainer: {
    padding: 20,
  },
  footer: {
    padding: 20,
    borderTopWidth: hairline,
  },
  supportSection: {
    marginBottom: 12,
  },
  supportContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  supportButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.controlInner,
    alignItems: 'center',
  },
  supportButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  version: {
    textAlign: 'center',
    fontSize: 12,
  },
});

export default SideMenu;