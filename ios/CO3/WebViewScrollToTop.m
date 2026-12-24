// No "scroll to the top" in web views on an iPad, or while the status bar is hidden.
//
// An iPhone held sideways shows no status bar, but iOS still takes a tap where it would be
// as "scroll to the top". The reader's top bar lies there: a tap on Back or Comments threw
// the chapter to its start, and the start was saved as the reader's place. On an iPad the
// status bar is always there, but the strip that takes the tap reaches into the top bar too.
//
// react-native-webview is the delegate of its scroll view, but has no prop for this and does
// not answer the question. If it ever does, drop this file and use what it offers.

#import <UIKit/UIKit.h>
#import <react-native-webview/RNCWebViewImpl.h>

@interface RNCWebViewImpl (TDMScrollToTop)
@end

@implementation RNCWebViewImpl (TDMScrollToTop)

- (BOOL)scrollViewShouldScrollToTop:(UIScrollView *)scrollView
{
  if (UIDevice.currentDevice.userInterfaceIdiom == UIUserInterfaceIdiomPad) {
    return NO;
  }
  UIStatusBarManager *statusBar = self.window.windowScene.statusBarManager;
  return statusBar != nil && !statusBar.statusBarHidden;
}

@end
