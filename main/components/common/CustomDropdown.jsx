import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Modal from './AppModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { backdropColor, dialogShadow, hairline, radius } from '../../utils/tokens';
import { hiddenFromScreenReader } from '../../utils/accessibility';
import { EDGE_TO_EDGE } from '../../utils/edgeToEdge';

const CustomDropdown = ({
                          selectedValue,
                          onValueChange,
                          children,
                          style,
                          theme,
                          placeholder = 'Select an option',
                          maxHeight = 300,
                          disabled = false,
                          accessibilityLabel
                        }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [dropdownLayout, setDropdownLayout] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const dropdownRef = useRef(null);
  const insets = useSafeAreaInsets();

  const options = React.Children.map(children, (child) => {
    if (React.isValidElement(child) && child.props) {
      return {
        label: child.props.label,
        value: child.props.value,
        image: child.props.image ?? null,
      };
    }
    return null;
  }).filter(Boolean);

  const selectedOption = options.find(option => option.value === selectedValue);
  const displayText = selectedOption ? selectedOption.label : placeholder;

  const handlePress = () => {
    if (disabled) return;
    if (!Keyboard.isVisible()) {
      open();
      return;
    }
    // The list would open behind the keyboard, and the field moves when it goes.
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      subscription.remove();
      setTimeout(open, 50);
    });
    Keyboard.dismiss();
  };

  const open = () => {
    dropdownRef.current?.measure((x, y, width, height, pageX, pageY) => {
      setDropdownLayout({
        x: pageX,
        y: pageY,
        width: width,
        height: height,
      });
      setIsVisible(true);
    });
  };

  // The field moves when the phone is turned, and the list would stay where it was.
  useEffect(() => {
    if (!isVisible) return undefined;
    const subscription = Dimensions.addEventListener('change', () => setIsVisible(false));
    return () => subscription.remove();
  }, [isVisible]);

  const handleOptionPress = (value) => {
    onValueChange(value);
    setIsVisible(false);
  };

  const handleClose = () => {
    setIsVisible(false);
  };

  // Calculate modal position
  const getModalStyle = () => {
    const { x, y, width, height } = dropdownLayout;
    const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
    const modalTop = y + height + 2; // Add small gap
    const modalLeft = x;

    // Calculate actual content height
    const itemHeight = 48; // Approximate height per item
    const wanted = Math.min(options.length * itemHeight, maxHeight);

    // Over the field where the list does not fit under it and has more room there.
    const roomBelow = screenHeight - insets.bottom - 10 - modalTop;
    const roomAbove = y - 2 - insets.top - 10;
    const above = wanted > roomBelow && roomAbove > roomBelow;
    const listHeight = Math.min(maxHeight, Math.max(96, above ? roomAbove : roomBelow));
    const adjustedTop = above ? y - 2 - Math.min(wanted, listHeight) : modalTop;
    const adjustedLeft = modalLeft + width > screenWidth ?
      screenWidth - width - 10 : modalLeft;

    return {
      position: 'absolute',
      top: Math.max(10, adjustedTop),
      left: Math.max(10, adjustedLeft),
      width: width,
      maxHeight: listHeight,
    };
  };

  return (
    <>
      <TouchableOpacity
        ref={dropdownRef}
        style={[
          styles.dropdown,
          {
            backgroundColor: theme?.inputBackground || '#fff',
            borderColor: theme?.borderColor || '#ddd',
          },
          style,
          disabled && styles.disabled
        ]}
        onPress={handlePress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        // Without a label the button reads its text, which is this value.
        accessibilityValue={accessibilityLabel ? { text: displayText } : undefined}
        accessibilityState={{ disabled }}
      >
        {selectedOption?.image ? <Image source={selectedOption.image} style={styles.optionImage} /> : null}
        <Text
          style={[
            styles.dropdownText,
            !selectedOption && styles.placeholderText,
            {
              color: selectedOption ? (theme?.textColor || '#000') : (theme?.placeholderColor || '#999')
            }
          ]}
          numberOfLines={1}
        >
          {displayText}
        </Text>
        <View style={styles.iconContainer} {...hiddenFromScreenReader(true)}>
          <Text style={[styles.dropdownIcon, { color: theme?.textColor || '#666' }]}>
            {isVisible ? '▲' : '▼'}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Like the app, or a place measured in the app is a status bar too low here. */}
      <Modal
        visible={isVisible}
        transparent={true}
        statusBarTranslucent={EDGE_TO_EDGE}
        navigationBarTranslucent={EDGE_TO_EDGE}
        animationType="fade"
        onRequestClose={handleClose}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={handleClose}
          accessible={false}
          importantForAccessibility="no"
        >
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: theme?.cardBackground || '#fff',
                borderColor: theme?.borderColor || '#ddd',
              },
              getModalStyle()
            ]}
            onAccessibilityEscape={handleClose}
          >
            <ScrollView
              style={styles.list}
              showsVerticalScrollIndicator={true}
              bounces={false}
              keyboardShouldPersistTaps="handled"
            >
              {options.map((option, index) => (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.option,
                    selectedValue === option.value && [
                      styles.selectedOption,
                      { backgroundColor: theme?.primaryColor ? `${theme.primaryColor}20` : '#f0f8ff' }
                    ],
                    index === options.length - 1 && styles.lastOption,
                    { borderBottomColor: theme?.borderColor || '#eee' }
                  ]}
                  onPress={() => handleOptionPress(option.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selectedValue === option.value }}
                >
                  {option.image ? <Image source={option.image} style={styles.optionImage} /> : null}
                  <Text
                    style={[
                      styles.optionText,
                      { color: theme?.textColor || '#000' },
                      selectedValue === option.value && [
                        styles.selectedOptionText,
                        { color: theme?.primaryColor || '#007AFF' }
                      ],
                    ]}
                  >
                    {option.label}
                  </Text>
                  {selectedValue === option.value && (
                    <Text
                      style={[styles.checkmark, { color: theme?.primaryColor || '#007AFF' }]}
                      {...hiddenFromScreenReader(true)}
                    >
                      ✓
                    </Text>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 48,
    borderWidth: hairline,
    borderRadius: radius.controlInner,
  },
  disabled: {
    opacity: 0.5,
  },
  dropdownText: {
    fontSize: 16,
    flex: 1,
  },
  placeholderText: {
    fontStyle: 'italic',
  },
  iconContainer: {
    marginLeft: 8,
  },
  dropdownIcon: {
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: backdropColor,
  },
  modalContent: {
    borderRadius: radius.panel,
    ...dialogShadow,
    borderWidth: hairline,
  },
  // Clips the tint of a selected first or last option to the corners.
  list: {
    flexShrink: 1,
    borderRadius: radius.panel,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
    borderBottomWidth: hairline,
  },
  lastOption: {
    borderBottomWidth: 0,
  },
  selectedOption: {
    // Background color applied inline with theme
  },
  optionText: {
    fontSize: 16,
    flex: 1,
  },
  // A small picture before a label, such as a language's flag.
  optionImage: {
    width: 24,
    height: 18,
    borderRadius: radius.cell,
    marginRight: 10,
  },
  selectedOptionText: {
    fontWeight: '500',
  },
  checkmark: {
    fontSize: 16,
    fontWeight: 'bold',
    marginLeft: 8,
  },
});

// Options are read from the props of these children; the element itself renders nothing.
CustomDropdown.Item = () => null;

export default CustomDropdown;
