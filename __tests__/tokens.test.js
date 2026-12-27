// The shadow of the chosen option in a segmented control.
const elevationOn = Platform => {
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { select: options => options.default, ...Platform }, StyleSheet: { hairlineWidth: 1 } }));
  return require('../main/utils/tokens').controlShadow.elevation;
};

test('on Android 9 the chosen option is not raised, or it would cover its own label', () => {
  expect(elevationOn({ OS: 'android', Version: 28 })).toBe(0);
  expect([24, 27, 29, 36].map(Version => elevationOn({ OS: 'android', Version }))).toEqual([1, 1, 1, 1]);
});
