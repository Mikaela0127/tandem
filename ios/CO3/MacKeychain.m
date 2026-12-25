// Where the Mac app keeps its secrets (main/storage/keychain.ts). Nothing here is in the iOS app.
//
// The keychain that iOS apps know refuses an app without a signature from Apple's developer
// program, so this uses the older login keychain. macOS gives an item there only to the app that
// stored it, and tells that app by its signature. Without a developer account every version has
// another one: after an update macOS asks the reader before it hands the item out. All secrets
// therefore lie in one item, and it is stored anew once the reader has said yes. So there is one
// question after an update, not one for each key and each use.

#import <TargetConditionals.h>
#if TARGET_OS_MACCATALYST

#import <LocalAuthentication/LocalAuthentication.h>
#import <React/RCTBridgeModule.h>
#import <Security/Security.h>

// The system has these for Mac Catalyst too, but Apple's headers do not offer them there.
#define LOGIN_KEYCHAIN(name) __asm("_SecKeychain" name) __attribute__((weak_import))
extern OSStatus KeychainAdd(
    CFTypeRef keychain, UInt32 serviceLength, const char *service, UInt32 accountLength,
    const char *account, UInt32 length, const void *data, CFTypeRef *item) LOGIN_KEYCHAIN("AddGenericPassword");
extern OSStatus KeychainFind(
    CFTypeRef keychains, UInt32 serviceLength, const char *service, UInt32 accountLength,
    const char *account, UInt32 *length, void **data, CFTypeRef *item) LOGIN_KEYCHAIN("FindGenericPassword");
extern OSStatus KeychainRead(
    CFTypeRef item, void *itemClass, void *attributes, UInt32 *length, void **data) LOGIN_KEYCHAIN("ItemCopyContent");
extern OSStatus KeychainChange(
    CFTypeRef item, const void *attributes, UInt32 length, const void *data) LOGIN_KEYCHAIN("ItemModifyContent");
extern OSStatus KeychainFree(void *attributes, void *data) LOGIN_KEYCHAIN("ItemFreeContent");
extern OSStatus KeychainDelete(CFTypeRef item) LOGIN_KEYCHAIN("ItemDelete");
extern OSStatus KeychainMayAsk(Boolean allowed) LOGIN_KEYCHAIN("SetUserInteractionAllowed");

typedef NSMutableDictionary<NSString *, NSDictionary *> Secrets;

@interface MacKeychain : NSObject <RCTBridgeModule>
@end

@implementation MacKeychain {
  // The reader has said no. The app then does not ask again by itself until it is started anew.
  BOOL _refused;
}

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

// One after the other, since every change reads and writes the whole; and not on the main queue,
// which would stand still while macOS asks.
- (dispatch_queue_t)methodQueue
{
  static dispatch_queue_t queue;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    queue = dispatch_queue_create("tandem.keychain", DISPATCH_QUEUE_SERIAL);
  });
  return queue;
}

// The name that macOS shows when it asks, and the app it belongs to.
static const char *const name = "Tandem";

static const char *account(void)
{
  return NSBundle.mainBundle.bundleIdentifier.UTF8String;
}

static OSStatus find(CFTypeRef *item)
{
  return KeychainFind(
      NULL, (UInt32)strlen(name), name, (UInt32)strlen(account()), account(), NULL, NULL, item);
}

/// All secrets by their service, or nil when macOS or the reader keeps them back.
- (nullable Secrets *)readAsking:(BOOL)mayAsk
{
  if (!KeychainFind) return nil;
  CFTypeRef item = NULL;
  OSStatus status = find(&item);
  if (status == errSecItemNotFound) return [Secrets new];
  if (status != errSecSuccess) return nil;

  UInt32 length = 0;
  void *data = NULL;
  KeychainMayAsk(false);
  status = KeychainRead(item, NULL, NULL, &length, &data);
  KeychainMayAsk(true);
  BOOL asked = NO;
  if (status != errSecSuccess && mayAsk) {
    status = KeychainRead(item, NULL, NULL, &length, &data);
    asked = status == errSecSuccess;
    _refused = !asked;
  }
  CFRelease(item);
  if (status != errSecSuccess) return nil;

  id read = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:data length:length]
                                            options:NSJSONReadingMutableContainers
                                              error:nil];
  KeychainFree(NULL, data);
  Secrets *secrets = [read isKindOfClass:NSMutableDictionary.class] ? read : [Secrets new];
  if (asked) [self write:secrets anew:YES];
  return secrets;
}

/// `anew`: as an item of this version of the app, in place of one that another version stored.
- (BOOL)write:(Secrets *)secrets anew:(BOOL)anew
{
  NSData *data = [NSJSONSerialization dataWithJSONObject:secrets options:0 error:nil];
  if (!data) return NO; // An empty item would take the place of all the secrets.
  CFTypeRef item = NULL;
  OSStatus status = find(&item);
  if (status == errSecSuccess && !anew && secrets.count) {
    status = KeychainChange(item, NULL, (UInt32)data.length, data.bytes);
  } else if (status == errSecSuccess || status == errSecItemNotFound) {
    if (item) status = KeychainDelete(item);
    else status = errSecSuccess;
    if (status == errSecSuccess && secrets.count) {
      status = KeychainAdd(
          NULL, (UInt32)strlen(name), name, (UInt32)strlen(account()), account(),
          (UInt32)data.length, data.bytes, NULL);
    }
  }
  if (item) CFRelease(item);
  return status == errSecSuccess;
}

- (void)change:(void (^)(Secrets *secrets))change
       resolve:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject
{
  // The reader is saving or deleting something: worth a question, even after a no.
  Secrets *secrets = [self readAsking:YES];
  if (secrets) change(secrets);
  if (secrets && [self write:secrets anew:NO]) resolve(nil);
  else reject(@"keychain", @"The login keychain was not changed", nil);
}

RCT_EXPORT_METHOD(get:(NSString *)service
               reason:(NSString *)reason
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject)
{
  Secrets *secrets = [self readAsking:!_refused];
  if (!secrets) return reject(@"keychain", @"The login keychain could not be read", nil);
  NSDictionary *secret = secrets[service];
  if (!secret) return resolve(nil);
  NSDictionary *found = @{@"username" : secret[@"username"] ?: @"", @"password" : secret[@"password"] ?: @""};
  if (![secret[@"guarded"] boolValue]) return resolve(found);
  // Touch ID, or the password of the Mac.
  LAContext *context = [LAContext new];
  [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication
          localizedReason:reason.length ? reason : @"Tandem"
                    reply:^(BOOL allowed, NSError *error) {
                      if (allowed) resolve(found);
                      else reject(@"keychain", @"Not allowed", nil);
                      [context invalidate]; // Until here the question needs it.
                    }];
}

RCT_EXPORT_METHOD(set:(NSString *)service
             username:(NSString *)username
             password:(NSString *)password
              guarded:(BOOL)guarded
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject)
{
  // As on an iPhone without a passcode: what could not be asked for is not taken either.
  if (guarded && ![[LAContext new] canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil]) {
    return reject(@"keychain", @"This Mac has neither Touch ID nor a password", nil);
  }
  [self change:^(Secrets *secrets) {
    secrets[service] = @{@"username" : username ?: @"", @"password" : password ?: @"", @"guarded" : @(guarded)};
  } resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(remove:(NSString *)service
                 resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [self change:^(Secrets *secrets) {
    [secrets removeObjectForKey:service];
  } resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(services:(BOOL)evenAfterNo
                   resolve:(RCTPromiseResolveBlock)resolve
                    reject:(RCTPromiseRejectBlock)reject)
{
  Secrets *secrets = [self readAsking:evenAfterNo || !_refused];
  if (secrets) resolve(secrets.allKeys);
  else reject(@"keychain", @"The login keychain could not be read", nil);
}

@end

#endif
