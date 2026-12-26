// Public method signatures used by the arm64 cross-build. On macOS use the SDK headers.
#define nil ((id)0)
#define NULL ((void*)0)
#define YES ((BOOL)1)
#define NO ((BOOL)0)
typedef _Bool BOOL;
typedef long NSInteger;
typedef unsigned long NSUInteger;
typedef struct { NSUInteger location, length; } NSRange;
typedef struct { double x, y; } CGPoint;
typedef struct { double width, height; } CGSize;
typedef struct { CGPoint origin; CGSize size; } CGRect;
typedef NSInteger WKNavigationActionPolicy, WKNavigationResponsePolicy, SFSpeechRecognizerAuthorizationStatus;
enum { WKNavigationActionPolicyCancel=0, WKNavigationActionPolicyAllow=1,
       WKNavigationResponsePolicyCancel=0, WKNavigationResponsePolicyAllow=1,
       NSUTF8StringEncoding=4, NSRegularExpressionSearch=1024, NSURLErrorCancelled=-999,
       UIScrollViewContentInsetAdjustmentNever=2, UIUserInterfaceStyleDark=2 };
@class NSDictionary, NSData, NSLocale, UIApplication, WKNavigation, WKUserContentController, WKScriptMessage;
@protocol UIApplicationDelegate @end
@protocol WKNavigationDelegate @end
@protocol WKScriptMessageHandler
- (void)userContentController:(WKUserContentController*)controller didReceiveScriptMessage:(WKScriptMessage*)message;
@end
typedef const void *dispatch_queue_t;
extern dispatch_queue_t dispatch_get_main_queue(void);
extern void dispatch_async(dispatch_queue_t queue, void (^block)(void));
__attribute__((objc_root_class))
@interface NSObject
+ (instancetype)new;
+ (instancetype)alloc;
+ (Class)class;
- (void)performSelector:(SEL)sel withObject:(id)obj afterDelay:(double)delay;
+ (void)cancelPreviousPerformRequestsWithTarget:(id)target;
- (BOOL)isKindOfClass:(Class)c;
@end
@interface NSString : NSObject
@property(readonly) NSUInteger length;
+ (instancetype)stringWithContentsOfFile:(NSString*)file encoding:(NSUInteger)encoding error:(id *)error;
- (NSString*)stringByReplacingOccurrencesOfString:(NSString*)what withString:(NSString*)with;
- (NSString*)substringToIndex:(NSUInteger)end;
- (BOOL)isEqualToString:(NSString*)other;
- (NSRange)rangeOfString:(NSString*)text options:(NSUInteger)flags;
@end
@interface NSBundle : NSObject
+ (instancetype)mainBundle;
- (NSString*)pathForResource:(NSString*)name ofType:(NSString*)extension;
@end
@interface NSUserDefaults : NSObject
+ (instancetype)standardUserDefaults;
- (NSString*)stringForKey:(NSString*)key;
- (void)removeObjectForKey:(NSString*)key;
- (void)setObject:(id)obj forKey:(NSString*)key;
@end
@interface NSNumber : NSObject
@property(readonly) NSInteger integerValue;
@end
@interface NSURL : NSObject
+ (instancetype)URLWithString:(NSString*)s;
+ (instancetype)fileURLWithPath:(NSString*)path;
@property(readonly) NSString *absoluteString, *host;
@property(readonly) NSNumber *port;
@end
@interface NSURLRequest : NSObject
+ (instancetype)requestWithURL:(NSURL*)url;
@property(readonly) NSURL *URL;
@end
@interface NSError : NSObject
@property(readonly) NSInteger code;
@end
@interface NSURLResponse : NSObject @end
@interface NSHTTPURLResponse : NSURLResponse
@property(readonly) NSInteger statusCode;
@end
@interface UIResponder : NSObject @end
@interface UIColor : NSObject
+ (UIColor*)colorWithRed:(double)red green:(double)green blue:(double)blue alpha:(double)alpha;
@end
@interface UIView : UIResponder
- (instancetype)initWithFrame:(CGRect)frame;
@property BOOL opaque;
@property(strong) UIColor *backgroundColor;
@end
@interface UIScrollView : UIView
@property NSInteger contentInsetAdjustmentBehavior;
@end
@interface UIViewController : UIResponder
@property(strong) UIView *view;
@property NSInteger overrideUserInterfaceStyle;
@end
@interface UIWindow : UIView
@property(strong) UIViewController *rootViewController;
- (void)makeKeyAndVisible;
@end
@interface UIScreen : NSObject
+ (instancetype)mainScreen;
@property(readonly) CGRect bounds;
@end
@interface WKUserContentController : NSObject
- (void)addScriptMessageHandler:(id<WKScriptMessageHandler>)handler name:(NSString*)name;
@end
@interface WKScriptMessage : NSObject
@property(readonly) id body;
@end
enum { SFSpeechRecognizerAuthorizationStatusNotDetermined = 0, SFSpeechRecognizerAuthorizationStatusDenied = 1,
       SFSpeechRecognizerAuthorizationStatusRestricted = 2, SFSpeechRecognizerAuthorizationStatusAuthorized = 3 };
@interface SFTranscription : NSObject
@property(readonly) NSString *formattedString;
@end
@interface SFSpeechRecognitionResult : NSObject
@property(readonly) SFTranscription *bestTranscription;
@property(readonly, getter=isFinal) BOOL final;
@end
@interface SFSpeechRecognitionTask : NSObject
- (void)cancel;
@end
@interface SFSpeechURLRecognitionRequest : NSObject
- (instancetype)initWithURL:(NSURL*)url;
@property BOOL requiresOnDeviceRecognition;
@property BOOL shouldReportPartialResults;
@end
@interface SFSpeechRecognizer : NSObject
+ (void)requestAuthorization:(void (^)(SFSpeechRecognizerAuthorizationStatus status))handler;
- (instancetype)initWithLocale:(NSLocale*)locale;
@property(readonly, getter=isAvailable) BOOL available;
- (SFSpeechRecognitionTask*)recognitionTaskWithRequest:(SFSpeechURLRecognitionRequest*)request
    resultHandler:(void (^)(SFSpeechRecognitionResult *result, NSError *error))handler;
@end
@interface WKWebViewConfiguration : NSObject
@property(copy) NSString *applicationNameForUserAgent;
@property(strong) WKUserContentController *userContentController;
@property BOOL allowsInlineMediaPlayback;
@property NSUInteger mediaTypesRequiringUserActionForPlayback;
@end
@interface WKWebView : UIView
- (instancetype)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration*)configuration;
@property(weak) id<WKNavigationDelegate> navigationDelegate;
@property BOOL allowsBackForwardNavigationGestures;
@property(readonly) UIScrollView *scrollView;
- (WKNavigation*)loadRequest:(NSURLRequest*)request;
- (void)stopLoading;
- (WKNavigation*)loadHTMLString:(NSString*)html baseURL:(NSURL*)base;
@property(readonly) NSURL *URL;
- (void)evaluateJavaScript:(NSString*)script completionHandler:(void (^)(id result, NSError *error))handler;
@end
@interface WKFrameInfo : NSObject
@property(readonly) BOOL isMainFrame;
@end
@interface WKNavigationAction : NSObject
@property(readonly) WKFrameInfo *targetFrame;
@property(readonly) NSURLRequest *request;
@end
@interface WKNavigationResponse : NSObject
@property(readonly) BOOL isForMainFrame;
@property(readonly) NSURLResponse *response;
@end
extern NSString *NSStringFromClass(Class c);
extern int UIApplicationMain(int argc, char **argv, NSString *principal, NSString *delegate);

typedef const void *SecTrustRef, *SecCertificateRef, *CFDataRef;
typedef NSInteger NSURLSessionAuthChallengeDisposition;
enum { NSURLSessionAuthChallengeUseCredential=0, NSURLSessionAuthChallengePerformDefaultHandling=1,
       NSURLSessionAuthChallengeCancelAuthenticationChallenge=2 };
extern SecCertificateRef SecTrustGetCertificateAtIndex(SecTrustRef,long);
extern CFDataRef SecCertificateCopyData(SecCertificateRef);
extern const unsigned char *CFDataGetBytePtr(CFDataRef);
extern long CFDataGetLength(CFDataRef);
extern void CFRelease(const void *);
extern unsigned char *CC_SHA256(const void *,unsigned int,unsigned char *);
@interface NSString (Pin)
+ (instancetype)stringWithUTF8String:(const char *)bytes;
+ (instancetype)stringWithFormat:(NSString*)format, ...;
- (NSString*)substringFromIndex:(NSUInteger)offset;
@end
@interface NSString (Share)
- (NSString*)stringByRemovingPercentEncoding;
- (BOOL)hasPrefix:(NSString*)prefix;
- (NSRange)rangeOfString:(NSString*)text;
- (NSData*)dataUsingEncoding:(NSUInteger)encoding;
- (NSString*)stringByAppendingString:(NSString*)suffix;
@end
@interface NSData : NSObject
- (NSString*)base64EncodedStringWithOptions:(NSUInteger)options;
- (instancetype)initWithBase64EncodedString:(NSString*)value options:(NSUInteger)options;
- (BOOL)writeToFile:(NSString*)path atomically:(BOOL)flag;
@end
@interface NSDictionary : NSObject
- (id)objectForKey:(id)key;
@end
@interface NSLocale : NSObject
+ (instancetype)localeWithLocaleIdentifier:(NSString*)identifier;
@end
extern NSString *NSTemporaryDirectory(void);
@interface NSURLProtectionSpace : NSObject
@property(readonly) SecTrustRef serverTrust;
@property(readonly) NSString *host;
@property(readonly) NSInteger port;
@end
@interface NSURLAuthenticationChallenge : NSObject
@property(readonly) NSURLProtectionSpace *protectionSpace;
@end
@interface NSURLCredential : NSObject
+ (instancetype)credentialForTrust:(SecTrustRef)trust;
@end
