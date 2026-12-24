// Open screens get the present theme.
import React from 'react';
import { act, create } from 'react-test-renderer';
import { withLiveTheme } from '../../main/utils/withLiveTheme';
import { AppContext } from '../../main/app';

let mockTextScale = 1;
const mockListeners = new Set();
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', isPad: false },
  Dimensions: {
    get: () => ({ width: 400 }),
    addEventListener: (_, listener) => {
      mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    },
  },
  PixelRatio: { getFontScale: () => mockTextScale },
}));
jest.mock('../../main/app', () => ({ AppContext: require('react').createContext({}) }));

describe('withLiveTheme', () => {
  it('gives an open screen the present theme, and draws it only for that', () => {
    const draws = [];
    const Screen = withLiveTheme(({ route }) => {
      draws.push(route.params);
      return null;
    });
    const route = { key: 'a', params: { workId: 7, currentTheme: 'opened with' } };
    const navigation = {};
    const at = value => (
      <AppContext.Provider value={value}>
        <Screen route={route} navigation={navigation} />
      </AppContext.Provider>
    );
    let tree;
    act(() => {
      tree = create(at({ currentTheme: 'light', other: 1 }));
    });
    act(() => tree.update(at({ currentTheme: 'light', other: 2 })));
    expect(draws).toEqual([{ workId: 7, currentTheme: 'light' }]);
    act(() => tree.update(at({ currentTheme: 'dark', other: 2 })));
    expect(draws).toHaveLength(2);
    expect(draws[1]).toEqual({ workId: 7, currentTheme: 'dark' });
  });

  it('gives every screen the tag search, whoever opened it', () => {
    const openTagSearch = () => {};
    let params;
    const Screen = withLiveTheme(({ route }) => {
      params = route.params;
      return null;
    });
    act(() => {
      create(
        <AppContext.Provider value={{ currentTheme: 'light', openTagSearch }}>
          <Screen route={{ key: 'a', params: { workId: 7 } }} />
        </AppContext.Provider>,
      );
    });
    expect(params.openTagSearch).toBe(openTagSearch);
  });

  it('opens a screen anew when the text size changes, unless it keeps its state', () => {
    const opened = [];
    const page = name => () => {
      React.useEffect(() => {
        opened.push(name);
      }, []);
      return null;
    };
    const Work = withLiveTheme(page('work'));
    const Reader = withLiveTheme(page('reader'), { keepsState: true });
    const route = { key: 'a', params: {} };
    act(() => {
      create(
        <AppContext.Provider value={{}}>
          <Work route={route} />
          <Reader route={route} />
        </AppContext.Provider>,
      );
    });
    act(() => {
      mockTextScale = 2;
      mockListeners.forEach(listener => listener());
    });
    expect(opened).toEqual(['work', 'reader', 'work']);
  });
});
