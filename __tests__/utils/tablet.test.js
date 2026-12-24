import fs from 'fs';
import path from 'path';

const load = platform => {
  let tablet;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: platform }));
    tablet = require('../../main/utils/tablet');
  });
  return tablet;
};
afterEach(() => jest.dontMock('react-native'));

test.each([
  ['an iPhone', { OS: 'ios', isPad: false }],
  ['Android', { OS: 'android' }],
  ['the web', { OS: 'web' }],
])('%s keeps its layout', (_name, platform) => {
  const { IS_TABLET, column, bottomSheet, WEB_CONTENT_MODE } = load(platform);
  expect(IS_TABLET).toBe(false);
  expect([column, bottomSheet]).toEqual([null, null]);
  expect(WEB_CONTENT_MODE).toBeUndefined();
});

test('an iPad gets centred columns that shrink with the window', () => {
  const { IS_TABLET, column, bottomSheet } = load({ OS: 'ios', isPad: true });
  expect(IS_TABLET).toBe(true);
  expect(column).toEqual({ width: '100%', maxWidth: 760, alignSelf: 'center' });
  expect(bottomSheet.maxWidth).toBeLessThan(column.maxWidth);
});

// Without all four, iPadOS does not let the window be resized.
test('the iOS app is built for iPad, in every orientation', () => {
  const ios = path.join(__dirname, '../../ios');
  const project = fs.readFileSync(path.join(ios, 'CO3.xcodeproj/project.pbxproj'), 'utf8');
  expect(project.match(/TARGETED_DEVICE_FAMILY = "1,2";/g)).toHaveLength(2);
  const plist = fs.readFileSync(path.join(ios, 'CO3/Info.plist'), 'utf8');
  const list = plist.split('<key>UISupportedInterfaceOrientations~ipad</key>')[1].split('</array>')[0];
  expect(list.match(/UIInterfaceOrientation\w+/g).sort()).toEqual([
    'UIInterfaceOrientationLandscapeLeft',
    'UIInterfaceOrientationLandscapeRight',
    'UIInterfaceOrientationPortrait',
    'UIInterfaceOrientationPortraitUpsideDown',
  ]);
  expect(plist).not.toContain('UIRequiresFullScreen');
});
