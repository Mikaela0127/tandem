// Three corrections to React Native's scroll views on an iPad. None of them has a prop, and
// React Native comes prebuilt, so a patch of its source would not be compiled. On an iPhone
// nothing here runs. Each one is left out if a later React Native drops the method it needs.
//
// 1. A tap near the top edge means "scroll to the top" on iPadOS, and that strip reaches
//    into the app's own headers: a tap on Back threw the list under it to its start.
// 2. The margins beside a centred column belong to the scroll view's outer view, so a swipe
//    that began there did not scroll.
// 3. `automaticallyAdjustKeyboardInsets` takes the keyboard's place on the screen for its
//    place in the window. In a window lower on the screen the field stayed behind the keyboard.

#import <UIKit/UIKit.h>
#import <objc/runtime.h>

@interface TDMTabletScrollViews : NSObject
@end

@implementation TDMTabletScrollViews

// Calls `make` with the present implementation and puts its result in place, for this class only.
static void TDMReplace(Class cls, SEL selector, id (^make)(IMP original))
{
  Method method = class_getInstanceMethod(cls, selector);
  if (method == NULL) {
    return;
  }
  IMP replacement = imp_implementationWithBlock(make(method_getImplementation(method)));
  if (!class_addMethod(cls, selector, replacement, method_getTypeEncoding(method))) {
    method_setImplementation(method, replacement);
  }
}

static NSNotification *TDMInWindow(NSNotification *notification, UIWindow *window)
{
  NSMutableDictionary *info = [notification.userInfo mutableCopy];
  for (NSString *key in @[ UIKeyboardFrameBeginUserInfoKey, UIKeyboardFrameEndUserInfoKey ]) {
    CGRect frame = [info[key] CGRectValue];
    // Without a height it is not a place (Prefer Cross-Fade Transitions).
    if (info[key] == nil || frame.size.height == 0) {
      continue;
    }
    info[key] = [NSValue valueWithCGRect:[window convertRect:frame fromCoordinateSpace:window.screen.coordinateSpace]];
  }
  return [NSNotification notificationWithName:notification.name object:notification.object userInfo:info];
}

+ (void)load
{
  if (UIDevice.currentDevice.userInterfaceIdiom != UIUserInterfaceIdiomPad) {
    return;
  }
  Class scrollView = NSClassFromString(@"RCTScrollViewComponentView");
  if (scrollView == Nil) {
    return;
  }

  TDMReplace(scrollView, @selector(scrollViewShouldScrollToTop:), ^id(IMP original) {
    return ^BOOL(__unused UIView *view, __unused UIScrollView *inner) {
      return NO;
    };
  });

  SEL hitTest = NSSelectorFromString(@"betterHitTest:withEvent:");
  TDMReplace(scrollView, hitTest, ^id(IMP original) {
    return ^UIView *(UIView *view, CGPoint point, UIEvent *event) {
      UIView *hit = ((UIView * (*)(id, SEL, CGPoint, UIEvent *)) original)(view, hitTest, point, event);
      UIView *inner = view.subviews.firstObject;
      return hit == view && [inner isKindOfClass:UIScrollView.class] ? inner : hit;
    };
  });

  SEL keyboard = NSSelectorFromString(@"_keyboardWillChangeFrame:");
  TDMReplace(scrollView, keyboard, ^id(IMP original) {
    return ^(UIView *view, NSNotification *notification) {
      NSNotification *local = view.window ? TDMInWindow(notification, view.window) : notification;
      ((void (*)(id, SEL, NSNotification *))original)(view, keyboard, local);
    };
  });
}

@end
