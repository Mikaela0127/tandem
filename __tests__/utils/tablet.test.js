import fs from 'fs';
import path from 'path';

const load = (platform, screen = { width: 411, height: 914 }, window = screen) => {
  let tablet;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({
      Platform: platform,
      Dimensions: { get: which => (which === 'screen' ? screen : window) },
    }));
    tablet = require('../../main/utils/tablet');
  });
  return tablet;
};
afterEach(() => jest.dontMock('react-native'));

test.each([
  ['an iPhone', { OS: 'ios', isPad: false }, { width: 440, height: 956 }],
  ['an Android phone', { OS: 'android' }, { width: 411, height: 914 }],
  ['an Android phone held sideways', { OS: 'android' }, { width: 914, height: 411 }],
  ['a large Android phone', { OS: 'android' }, { width: 599.4, height: 1100 }],
  ['the web', { OS: 'web' }, { width: 1920, height: 1080 }],
])('%s keeps its layout', (_name, platform, screen) => {
  const { IS_TABLET, column, bottomSheet, WEB_CONTENT_MODE } = load(platform, screen);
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

test('an iPad keeps what only it has', () => {
  // Its window says nothing: it is an iPad in the smallest one too.
  const { IS_TABLET, IS_IPAD, WEB_CONTENT_MODE } = load({ OS: 'ios', isPad: true }, { width: 320, height: 500 });
  expect([IS_TABLET, IS_IPAD, WEB_CONTENT_MODE]).toEqual([true, true, 'mobile']);
});

test('the Mac app is that of an iPad, and knows that it is on a Mac', () => {
  const { IS_MAC, IS_IPAD, IS_TABLET } = load({ OS: 'ios', isPad: true, isMacCatalyst: true });
  expect([IS_MAC, IS_IPAD, IS_TABLET]).toEqual([true, true, true]);
});

test.each([
  ['an iPhone', { OS: 'ios', isPad: false, isMacCatalyst: false }],
  ['an iPad', { OS: 'ios', isPad: true, isMacCatalyst: false }],
  ['an Android tablet', { OS: 'android' }],
])('%s is not a Mac', (_name, platform) => {
  expect(load(platform, { width: 800, height: 1280 }).IS_MAC).toBe(false);
});

test.each([
  ['8 inch, upright', { width: 600, height: 960 }],
  ['8 inch, sideways', { width: 960, height: 600 }],
  ['11 inch', { width: 800, height: 1280 }],
  // 800 pixels at 213 dpi, and a side that falls just short of the limit in binary.
  ['7 inch', { width: 600.94, height: 961.5 }],
  ['rounded as Android does', { width: 599.6, height: 1000 }],
])('an Android tablet has the columns of an iPad: %s', (_name, screen) => {
  const { IS_TABLET, IS_IPAD, column, bottomSheet, WEB_CONTENT_MODE } = load({ OS: 'android' }, screen);
  const ipad = load({ OS: 'ios', isPad: true });
  expect([IS_TABLET, IS_IPAD]).toEqual([true, false]);
  expect([column, bottomSheet]).toEqual([ipad.column, ipad.bottomSheet]);
  expect(WEB_CONTENT_MODE).toBeUndefined();
});

test('an app that starts in a part of the screen is still on a tablet', () => {
  const { IS_TABLET } = load({ OS: 'android' }, { width: 1280, height: 800 }, { width: 400, height: 800 });
  expect(IS_TABLET).toBe(true);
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

test('a line of a chapter has as many letters at any text size of the system', () => {
  const android = load({ OS: 'android' }, { width: 1280, height: 800 });
  expect([1, 1.3, 2].map(scale => android.readerLine(scale))).toEqual(['40em', '52em', '80em']);
  // An iPad does not enlarge the page.
  const ipad = load({ OS: 'ios', isPad: true });
  expect([1, 1.3, 2].map(scale => ipad.readerLine(scale))).toEqual(['40em', '40em', '40em']);
  // Narrow margins make the line longer, wide ones shorter.
  expect(['narrow', 'normal', 'wide'].map(margin => ipad.readerLine(1, margin))).toEqual(['46em', '40em', '34em']);
  expect(android.readerLine(1.3, 'wide')).toBe('44.2em');
});
