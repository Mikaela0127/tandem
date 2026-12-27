// Registers ReadingScreen.swift with React Native.

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(ReadingScreen, NSObject)
RCT_EXTERN_METHOD(set:(BOOL)keepOn light:(double)light)
RCT_EXTERN_METHOD(look:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
@end
