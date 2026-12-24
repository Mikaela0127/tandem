import React, { useContext } from 'react';
import { TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { BesideList } from '../../utils/morePane';

/** The arrow in the header of a page. Beside the list that opened the page there is none. */
export default function BackButton({ onPress, color, style }) {
  const { t } = useTranslation();
  // The titles keep 16 from the arrow; without it they line up with the page.
  if (useContext(BesideList)) return <View style={{ marginLeft: -16 }} />;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={t('general_back')}
    >
      <Icon name="arrow-back" size={24} color={color} />
    </TouchableOpacity>
  );
}
