// Redirect guard for translation provider requests (translation design, section 12).
//
// React Native's RCTHTTPRequestHandler follows redirects itself. On a 307/308 the new
// request carries the body again, so a key in the body (NiuTrans) would reach the new
// host, and the handler attaches the cookies stored for the new URL (the AO3 session
// among them). Provider requests carry the header below, set by guardedFetch in
// main/translation/providers/http.ts. For those requests only, a redirect that leaves
// the origin (scheme, host and port) of the first request is not followed: the
// handler is given no new request, so the 3xx itself reaches the app, which refuses
// it. AO3 pages rely on redirects and never carry the header.

#import <Foundation/Foundation.h>
#import <objc/runtime.h>
#import <React/RCTHTTPRequestHandler.h>
#import <React/RCTLog.h>

static NSString *const TDMGuardHeader = @"X-Tandem-Guard";

static NSNumber *TDMPort(NSURL *url)
{
  if (url.port != nil) {
    return url.port;
  }
  NSString *scheme = url.scheme.lowercaseString;
  return [scheme isEqualToString:@"https"] ? @443 : [scheme isEqualToString:@"http"] ? @80 : @-1;
}

static BOOL TDMSameOrigin(NSURL *a, NSURL *b)
{
  if (a == nil || b == nil || a.host == nil || b.host == nil) {
    return NO;
  }
  return [a.scheme.lowercaseString isEqualToString:b.scheme.lowercaseString] &&
      [a.host.lowercaseString isEqualToString:b.host.lowercaseString] && [TDMPort(a) isEqualToNumber:TDMPort(b)];
}

typedef void (*TDMRedirectIMP)(
    id, SEL, NSURLSession *, NSURLSessionTask *, NSHTTPURLResponse *, NSURLRequest *, void (^)(NSURLRequest *));

@interface TDMProviderRedirectGuard : NSObject
@end

@implementation TDMProviderRedirectGuard

+ (void)load
{
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    SEL selector = @selector(URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:);
    Method method = class_getInstanceMethod([RCTHTTPRequestHandler class], selector);
    if (method == NULL) {
      // React Native no longer handles redirects here, so nothing is guarded: say so in
      // every build (a red box in development). Check this after upgrading React Native.
      RCTLogError(@"Provider redirect guard not installed: RCTHTTPRequestHandler has no redirect handler");
      return;
    }
    TDMRedirectIMP original = (TDMRedirectIMP)method_getImplementation(method);
    id guarded = ^(id handler,
                   NSURLSession *session,
                   NSURLSessionTask *task,
                   NSHTTPURLResponse *response,
                   NSURLRequest *request,
                   void (^completionHandler)(NSURLRequest *)) {
      NSURLRequest *first = task.originalRequest;
      if ([first valueForHTTPHeaderField:TDMGuardHeader] != nil && !TDMSameOrigin(first.URL, request.URL)) {
        completionHandler(nil);
        return;
      }
      original(handler, selector, session, task, response, request, completionHandler);
    };
    method_setImplementation(method, imp_implementationWithBlock(guarded));
  });
}

@end
