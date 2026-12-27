import React, { useContext } from 'react';
import { TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { BesideList, titleShift } from '../../utils/morePane';
import { useContentWidth } from '../../utils/shell';
import { PAGE_PADDING, useWideLayout } from '../../utils/wideLayout';

/**
 * The arrow in the header of a page. Beside the list that opened the page there is none;
 * `page` then tells how the title lines up with the content (see `titleShift`), or is
 * 'cards' for a list of works.
 */
export default function BackButton({ onPress, color, style, page }) {
  const { t } = useTranslation();
  const width = useContentWidth();
  const { columns } = useWideLayout();
  if (useContext(BesideList)) {
    const cards = columns > 1 ? { wide: true, content: PAGE_PADDING } : undefined;
    return <View style={{ marginLeft: titleShift(width, page === 'cards' ? cards : page) }} />;
  }
  return (
    <TouchableOpacity
      onPress={onPress}
      style={style}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={t('general_back')}
    >
      <Icon name="arrow-back" size={24} color={color} />
    </TouchableOpacity>
  );
}
