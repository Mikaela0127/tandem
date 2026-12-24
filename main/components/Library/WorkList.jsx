import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { column, IS_TABLET } from '../../utils/tablet';
import { useContentWidth } from '../../utils/shell';
import { useKeptPlace } from '../../utils/keptPlace';
import { useTextScale } from '../../utils/windowSize';
import { CardDialogsHost } from './CardDialogs';
import { CARD_GAP, cardColumns, PAGE_PADDING } from '../../utils/wideLayout';

const VIEWABILITY = { itemVisiblePercentThreshold: 50 };
const TRIES = 6;
const RETRY = 60;
const SETTLE = 500;

/**
 * A list of work cards, on a tablet in as many columns as fit. Takes the props of FlatList.
 * `renderItem` also gets `cardWidth`, for the card: undefined in a single column.
 * `besideWidth`: what stands beside the list on its page. `theme`: for the menus of the cards.
 */
const TabletWorkList = ({
  data,
  renderItem,
  keyExtractor,
  contentContainerStyle,
  besideWidth = 0,
  theme,
  ...rest
}) => {
  const width = useContentWidth() - besideWidth;
  const textScale = useTextScale();
  const { columns, cardWidth } = cardColumns(width, textScale);
  // In the same number of columns the cards get another height all the same.
  const { list, props, cardRef } = useKeptPlace(`${width} ${textScale}`);
  // Its content grows with every row that is drawn, not only after a change.
  const { onContentSizeChange: _, ...keptProps } = props ?? {};

  // Rows of our own and not `numColumns`: FlatList cannot change that without starting
  // over, which would lose the place whenever the window is turned or resized.
  const rows = useMemo(() => {
    const result = [];
    for (let i = 0; i < data.length; i += columns) result.push(data.slice(i, i + columns));
    return result;
  }, [data, columns]);

  const renderRow = useCallback(
    ({ item: row, index }) => (
      // Not a row of one: a long tag would push a lone card past the edge of the window.
      <View style={cardWidth && styles.row}>
        {row.map((item, i) => (
          <View
            key={keyExtractor(item, index * columns + i)}
            ref={cardRef(keyExtractor(item, index * columns + i))}
            style={cardWidth && { width: cardWidth }}
          >
            {renderItem({ item, index: index * columns + i, cardWidth })}
          </View>
        ))}
      </View>
    ),
    [renderItem, keyExtractor, columns, cardWidth, cardRef],
  );

  // The first work on show stays on show when the number of columns changes.
  const first = useRef(0);
  const shownColumns = useRef(columns);
  const shownScale = useRef(textScale);
  const tries = useRef(0);
  const timer = useRef(null);
  const placedAt = useRef(0);
  const rowCount = useRef(rows.length);
  rowCount.current = rows.length;
  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    // Not what putting the list back brought into view: the place would drift by a part of
    // a row with every turn.
    if (!viewableItems.length || Date.now() - placedAt.current < SETTLE) return;
    first.current = viewableItems[0].index * shownColumns.current;
  }).current;
  // More than once: rows that were not laid out before move the ones after them.
  const place = useCallback(() => {
    // Another category or search can leave fewer works than there were at the place.
    if (tries.current <= 0 || rowCount.current === 0) return;
    tries.current -= 1;
    placedAt.current = Date.now();
    clearTimeout(timer.current);
    timer.current = setTimeout(place, RETRY);
    list.current?.scrollToIndex({
      index: Math.min(rowCount.current - 1, Math.floor(first.current / shownColumns.current)),
      viewOffset: CARD_GAP,
      animated: false,
    });
  }, [list]);
  useEffect(() => {
    // With another text size the list is a new one, at its top.
    if (shownColumns.current === columns && shownScale.current === textScale) return;
    shownColumns.current = columns;
    shownScale.current = textScale;
    // At the top it stays there, with the header.
    tries.current = first.current === 0 ? 0 : TRIES;
    place();
  }, [columns, textScale, place]);
  const letGo = useCallback(() => {
    tries.current = 0;
    placedAt.current = 0;
    clearTimeout(timer.current);
  }, []);
  useEffect(() => letGo, [letGo]);
  // Not laid out up to there yet: near the place, for the next try.
  const onScrollToIndexFailed = useCallback(({ index, averageItemLength }) => {
    list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
  }, [list]);

  return (
    <CardDialogsHost theme={theme}>
      <FlatList
        key={textScale}
        {...rest}
        {...keptProps}
        ref={list}
        data={rows}
        renderItem={renderRow}
        keyExtractor={(row, index) => String(keyExtractor(row[0], index * columns))}
        contentContainerStyle={[contentContainerStyle, columns === 1 ? column : styles.wide]}
        viewabilityConfig={VIEWABILITY}
        onViewableItemsChanged={onViewableItemsChanged}
        onScrollToIndexFailed={onScrollToIndexFailed}
        onScrollBeginDrag={() => {
          letGo();
          keptProps.onScrollBeginDrag?.();
        }}
      />
    </CardDialogsHost>
  );
};

const PhoneWorkList = ({ besideWidth: _, theme: _theme, ...props }) => <FlatList {...props} />;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: CARD_GAP },
  wide: { paddingHorizontal: PAGE_PADDING },
});

export default IS_TABLET ? TabletWorkList : PhoneWorkList;
