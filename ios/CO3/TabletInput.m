// Registers TabletInput.swift with React Native, and what a mouse or trackpad needs from
// React Native's own views on an iPad. On an iPhone nothing here runs. Each part is left out
// if a later React Native drops the class it needs.
//
// 1. React Native takes a click with the second button for a tap, so it would open the work
//    whose menu was meant.
// 2. The pointer takes the shape of the button under it, or lights up a card. React Native's
//    `cursor` style does this one view at a time; here every button of the app has it, with
//    the size and corners it has at that moment.

#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <UIKit/UIKit.h>
#import <objc/message.h>
#import <objc/runtime.h>

@interface RCT_EXTERN_MODULE(TabletInput, RCTEventEmitter)
RCT_EXTERN_METHOD(setKeys:(NSArray *)keys)
#if TARGET_OS_MACCATALYST // MacApp.swift
RCT_EXTERN_METHOD(setMenus:(NSArray *)menus language:(NSString *)language)
RCT_EXTERN_METHOD(savePanel:(NSString *)path
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(hold:(BOOL)on)
RCT_EXTERN__BLOCKING_SYNCHRONOUS_METHOD(saved)
#endif
@end

@interface TDMPointer : NSObject <UIPointerInteractionDelegate>
@end

@implementation TDMPointer

+ (instancetype)shared
{
  static TDMPointer *shared;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    shared = [TDMPointer new];
  });
  return shared;
}

- (UIPointerStyle *)pointerInteraction:(UIPointerInteraction *)interaction styleForRegion:(__unused UIPointerRegion *)region
{
  UIView *view = interaction.view;
  if (view.window == nil || (view.accessibilityTraits & UIAccessibilityTraitNotEnabled) != 0) {
    return nil;
  }
  CGSize size = view.bounds.size;
  UIPreviewParameters *shape = [UIPreviewParameters new];
  shape.backgroundColor = UIColor.clearColor;
  shape.visiblePath = [UIBezierPath bezierPathWithRoundedRect:view.bounds
                                                 cornerRadius:MIN(view.layer.cornerRadius ?: 8, size.height / 2)];
  UITargetedPreview *preview = [[UITargetedPreview alloc] initWithView:view parameters:shape];
  if (size.width <= 200 && size.height <= 80) {
    return [UIPointerStyle styleWithEffect:[UIPointerHighlightEffect effectWithPreview:preview] shape:nil];
  }
  UIPointerHoverEffect *hover = [UIPointerHoverEffect effectWithPreview:preview];
  hover.preferredTintMode = UIPointerEffectTintModeOverlay;
  hover.prefersShadow = NO;
  hover.prefersScaledContent = NO;
  return [UIPointerStyle styleWithEffect:hover shape:nil];
}

+ (void)view:(UIView *)view isButton:(BOOL)isButton
{
  static char key;
  UIPointerInteraction *interaction = objc_getAssociatedObject(view, &key);
  if (isButton == (interaction != nil)) {
    return;
  }
  if (isButton) {
    interaction = [[UIPointerInteraction alloc] initWithDelegate:TDMPointer.shared];
    [view addInteraction:interaction];
  } else {
    [view removeInteraction:interaction];
    interaction = nil;
  }
  objc_setAssociatedObject(view, &key, interaction, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

+ (void)load
{
  if (UIDevice.currentDevice.userInterfaceIdiom != UIUserInterfaceIdiomPad) {
    return;
  }

  Class touches = NSClassFromString(@"RCTSurfaceTouchHandler");
  SEL receives = @selector(shouldReceiveEvent:);
  if (touches != Nil) {
    Class parent = class_getSuperclass(touches);
    IMP original = class_getMethodImplementation(parent, receives);
    IMP replacement = imp_implementationWithBlock(^BOOL(UIGestureRecognizer *recognizer, UIEvent *event) {
      if ((event.buttonMask & UIEventButtonMaskSecondary) != 0) {
        return NO;
      }
      return ((BOOL(*)(id, SEL, UIEvent *))original)(recognizer, receives, event);
    });
    class_addMethod(touches, receives, replacement, method_getTypeEncoding(class_getInstanceMethod(parent, receives)));
  }

  Class views = NSClassFromString(@"RCTViewComponentView");
  SEL traits = @selector(setAccessibilityTraits:);
  if (views != Nil) {
    Class parent = class_getSuperclass(views);
    IMP original = class_getMethodImplementation(parent, traits);
    IMP replacement = imp_implementationWithBlock(^(UIView *view, UIAccessibilityTraits value) {
      ((void (*)(id, SEL, UIAccessibilityTraits))original)(view, traits, value);
      [TDMPointer view:view isButton:(value & (UIAccessibilityTraitButton | UIAccessibilityTraitLink)) != 0];
    });
    class_addMethod(views, traits, replacement, method_getTypeEncoding(class_getInstanceMethod(parent, traits)));
  }
}

@end
