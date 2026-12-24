// "More" on a tablet: a navigator of its own, so that a page opens beside the list and not
// over the whole window. In a small window it covers the list instead, and the same page
// stays open when the window changes between the two.
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CommonActions, StackActions, useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BesideList, moreListWidth, withPage } from '../utils/morePane';
import { useBack } from '../utils/useBack';
import { useKeyCommands } from '../utils/keyCommands';
import { ShellInset, useContentWidth } from '../utils/shell';
import { hairline } from '../utils/tokens';
import { useTextScale } from '../utils/windowSize';

const Stack = createNativeStackNavigator();
const LIST = 'MoreList';
const FIRST_PAGE = 'Preferences';

// The page to open beside the list when the reader comes back to it.
let lastPage = FIRST_PAGE;

// The props of the list, which change with every render of the app.
const Shared = createContext(null);

// The first page of the navigator: the list itself where it has no room beside a page.
const ListPage = () => {
  const { list: List, params, wide, textScale, open } = useContext(Shared);
  const { currentTheme } = params;
  if (wide) return <View style={[styles.fill, { backgroundColor: currentTheme.backgroundColor }]} />;
  return <List key={textScale} currentTheme={currentTheme} onPress={open} />;
};

const Split = ({ state, navigation, children }) => {
  const { list: List, params, wide, listWidth, textScale, opened, open, focused } = useContext(Shared);
  const { currentTheme } = params;
  const inset = useContext(ShellInset);
  // A page that nobody asked for goes away again when the window has room for one part only.
  const unasked = useRef(false);

  const show = name => {
    lastPage = name;
    navigation.dispatch(current =>
      CommonActions.reset(withPage(current, { name, params })),
    );
  };
  opened.current = name => {
    unasked.current = false;
    if (state.routes[1]?.name !== name) show(name);
    else if (state.index > 1) navigation.dispatch(StackActions.pop(state.index - 1));
  };

  // The navigator takes no action before its own first effects, which come after those here.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const empty = state.index === 0;
  useLayoutEffect(() => {
    if (!ready) return;
    if (wide && empty) {
      unasked.current = true;
      show(lastPage);
    } else if (!wide && !empty && unasked.current) {
      unasked.current = false;
      navigation.dispatch(StackActions.popToTop());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, wide, empty]);

  // Beside the list the first page has nowhere to go back to.
  const first = focused && wide && state.index === 1;
  useKeyCommands([{ input: '[', command: true, run: () => {} }], { active: first });
  // Android's Back leaves the app from here, as it does from the other places.
  useBack(() => BackHandler.exitApp(), first);

  return (
    <View style={[styles.fill, styles.row]}>
      {wide ? (
        <View
          style={[styles.list, { width: listWidth, borderRightColor: currentTheme.borderColor }]}
        >
          <List
            key={textScale}
            currentTheme={currentTheme}
            onPress={open}
            selected={state.routes[1]?.name}
          />
        </View>
      ) : null}
      <ShellInset.Provider value={inset + listWidth}>
        <View
          style={styles.fill}
          onTouchStart={() => (unasked.current = false)}
          // A trackpad or a mouse scrolls without touching.
          onScrollShouldSetResponderCapture={() => {
            unasked.current = false;
            return false;
          }}
        >
          {/* Its own: the insets are those of this part, not of the window. */}
          <SafeAreaProvider style={styles.fill}>{children}</SafeAreaProvider>
        </View>
      </ShellInset.Provider>
    </View>
  );
};

const renderSplit = props => <Split {...props} />;

// The page that the list opened, and not one that this page has opened over itself.
const isFirst = (navigation, route) => navigation.getState().routes[1]?.key === route.key;

const PageLayout = ({ route, navigation, children }) => {
  const { wide } = useContext(Shared);
  return <BesideList.Provider value={wide && isFirst(navigation, route)}>{children}</BesideList.Provider>;
};
const renderPage = props => <PageLayout {...props} />;

export default function MoreSplit({ list, pages, params, barHeight = 0 }) {
  const width = useContentWidth();
  const textScale = useTextScale();
  const listWidth = moreListWidth(width, textScale);
  const wide = listWidth > 0;
  const opened = useRef(() => {});
  const open = useRef(name => opened.current(name)).current;
  const focused = useIsFocused();

  return (
    <Shared.Provider value={{ list, params, wide, listWidth, textScale, opened, open, focused }}>
      {/* The bar at the bottom of a small window lies over the pages. */}
      <View style={[styles.fill, { paddingBottom: barHeight }]}>
        <Stack.Navigator
          layout={renderSplit}
          screenLayout={renderPage}
          screenOptions={({ route, navigation }) => {
            const beside = wide && isFirst(navigation, route);
            return { headerShown: false, animation: beside ? 'none' : 'default', gestureEnabled: !beside };
          }}
        >
          <Stack.Screen name={LIST} component={ListPage} />
          {Object.entries(pages).map(([name, page]) => (
            <Stack.Screen key={name} name={name} component={page} />
          ))}
        </Stack.Navigator>
      </View>
    </Shared.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  list: { borderRightWidth: hairline },
});
