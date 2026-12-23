import React from 'react';
import {
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from './common/AppModal';
import { backdropColor, dialogShadow, hairline, radius } from '../utils/tokens';

const CustomAlert = ({
  visible,
  title,
  message,
  onClose,
  theme,
  confirmText = 'OK',
  onConfirm,
}) => {
  const handleConfirm = () => {
    if (onConfirm) onConfirm();
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.overlay}>
        <Pressable
          style={styles.overlayPressable}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
          onAccessibilityEscape={onClose}
        >
          <View style={styles.container}>
            <Pressable
              style={[
                styles.alertBox,
                { backgroundColor: theme.cardBackground, borderColor: theme.borderColor },
              ]}
              onPress={() => {}}
              accessible={false}
              importantForAccessibility="no"
            >
              <Text style={[styles.title, { color: theme.textColor }]} accessibilityRole="header">
                {title}
              </Text>
              <Text style={[styles.message, { color: theme.textColor }]}>
                {message}
              </Text>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: theme.accentFill }]}
                onPress={handleConfirm}
                accessibilityRole="button"
              >
                <Text style={[styles.buttonText, { color: theme.onAccent }]}>{confirmText}</Text>
              </TouchableOpacity>
            </Pressable>
          </View>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: backdropColor,
  },
  overlayPressable: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    width: '80%',
    maxWidth: 300,
  },
  alertBox: {
    borderRadius: radius.surface,
    borderWidth: hairline,
    ...dialogShadow,
    padding: 20,
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 10,
    textAlign: 'center',
  },
  message: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
  },
  button: {
    borderRadius: radius.controlInner,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  buttonText: {
    fontWeight: '600',
    fontSize: 16,
  },
});

export default CustomAlert;
