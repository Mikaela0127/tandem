import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { radius } from '../../utils/tokens';
import { TAB_ROLE } from '../../utils/accessibility';

const NavItem = ({ icon, label, active, theme, onPress }) => {
  return (
    <TouchableOpacity
      style={styles.navItem}
      onPress={onPress}
      accessibilityRole={TAB_ROLE}
      accessibilityState={{ selected: !!active }}
    >
      <Icon
        name={icon}
        size={24}
        color={active ? theme.primaryColor : theme.secondaryTextColor}
      />
      <Text
        style={[
          styles.navLabel,
          { color: active ? theme.primaryColor : theme.secondaryTextColor },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  navItem: {
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: radius.controlInner,
  },
  navLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 4,
  },
});

export default NavItem;
