#if __has_include(<UIKit/UIKit.h>)
#import <UIKit/UIKit.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#import <WebKit/WebKit.h>
#else
#import "Interfaces.h"
#endif

@interface Companion : UIResponder <UIApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler>
@property(nonatomic,strong) UIWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,copy) NSString *page;
@property(nonatomic,copy) NSString *server;
@property(nonatomic,copy) NSString *pin;
@property(nonatomic,copy) NSString *pendingShare;
@property(nonatomic,strong) SFSpeechRecognizer *speechRecognizer;
@property(nonatomic,strong) SFSpeechRecognitionTask *speechTask;
@end

@implementation Companion
- (void)showSetup:(BOOL)failed {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    self.server = nil;
    self.pin = nil;
    [self.web stopLoading];
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:@"phoneAddress"];
    if(!self.page) {
        NSString *path = [[NSBundle mainBundle] pathForResource:@"connect" ofType:@"html"];
        self.page = [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:NULL];
    }
    NSString *html = [self.page stringByReplacingOccurrencesOfString:@"__ADDRESS__" withString:saved ?: @""];
    html = [html stringByReplacingOccurrencesOfString:@"__FAILED__" withString:failed ? @"yes" : @"no"];
    [self.web loadHTMLString:html baseURL:[NSURL URLWithString:@"https://setup.athena.invalid/"]];
}

- (void)webView:(WKWebView *)web didReceiveAuthenticationChallenge:(NSURLAuthenticationChallenge *)challenge
 completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))finish {
    if (!self.pin.length) { finish(NSURLSessionAuthChallengePerformDefaultHandling,nil); return; }
    NSURLProtectionSpace *space = challenge.protectionSpace;
    SecTrustRef trust = space.serverTrust;
    if (trust && self.server && space.port == 47832 &&
        [space.host isEqualToString:[NSURL URLWithString:self.server].host]) {
        SecCertificateRef leaf = SecTrustGetCertificateAtIndex(trust,0);
        CFDataRef der = leaf ? SecCertificateCopyData(leaf) : NULL;
        if (der) {
            unsigned char hash[32];
            CC_SHA256(CFDataGetBytePtr(der),(unsigned int)CFDataGetLength(der),hash);
            CFRelease(der);
            char out[65]={0};
            const char *digits="0123456789abcdef";
            for(int i=0;i<32;i++) {
                out[2*i]=digits[hash[i]>>4];
                out[2*i+1]=digits[hash[i]&15];
            }
            if ([self.pin isEqualToString:[NSString stringWithUTF8String:out]]) {
                finish(NSURLSessionAuthChallengeUseCredential,[NSURLCredential credentialForTrust:trust]);
                return;
            }
        }
    }
    finish(NSURLSessionAuthChallengeCancelAuthenticationChallenge,nil);
}

- (void)connectionTimeout {
    if (self.server) [self showSetup:YES];
}

- (void)replySpeech:(NSString*)requestId text:(NSString*)text error:(NSString*)error {
    NSString *t = text ? text : @"";
    NSString *e = error ? error : @"";
    NSString *t64 = [[t dataUsingEncoding:NSUTF8StringEncoding] base64EncodedStringWithOptions:0];
    NSString *e64 = [[e dataUsingEncoding:NSUTF8StringEncoding] base64EncodedStringWithOptions:0];
    NSString *js = [NSString stringWithFormat:@"window.__athenaNativeSpeechResult&&window.__athenaNativeSpeechResult('%@','%@','%@')", requestId, t64, e64];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self.web evaluateJavaScript:js completionHandler:nil];
    });
}

- (void)runSpeechFile:(NSString*)path requestId:(NSString*)requestId {
    if (!self.speechRecognizer)
        self.speechRecognizer = [[SFSpeechRecognizer alloc] initWithLocale:[NSLocale localeWithLocaleIdentifier:@"en-US"]];
    SFSpeechRecognizer *recognizer = self.speechRecognizer;
    if (![recognizer isAvailable]) {
        [self replySpeech:requestId text:@"" error:@"Speech recognizer is unavailable."];
        return;
    }
    SFSpeechURLRecognitionRequest *request = [[SFSpeechURLRecognitionRequest alloc] initWithURL:[NSURL fileURLWithPath:path]];
    request.requiresOnDeviceRecognition = YES;
    request.shouldReportPartialResults = NO;
    self.speechTask = [recognizer recognitionTaskWithRequest:request resultHandler:^(SFSpeechRecognitionResult *result, NSError *error) {
        if (result && result.bestTranscription.formattedString.length) {
            [self replySpeech:requestId text:result.bestTranscription.formattedString error:@""];
        } else if (error) {
            [self replySpeech:requestId text:@"" error:@"On-device speech could not transcribe that."];
        }
    }];
}

- (void)userContentController:(WKUserContentController*)controller didReceiveScriptMessage:(WKScriptMessage*)message {
    NSDictionary *body = (NSDictionary*)message.body;
    NSString *requestId = [body objectForKey:@"id"];
    NSString *encoded = [body objectForKey:@"audio"];
    if (!requestId.length || !encoded.length) return;
    NSData *data = [[NSData alloc] initWithBase64EncodedString:encoded options:0];
    if (!data) {
        [self replySpeech:requestId text:@"" error:@"Audio could not be read."];
        return;
    }
    NSString *path = [NSTemporaryDirectory() stringByAppendingString:@"athena-speech.m4a"];
    if (![data writeToFile:path atomically:YES]) {
        [self replySpeech:requestId text:@"" error:@"Audio could not be saved."];
        return;
    }
    [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
        if (status != SFSpeechRecognizerAuthorizationStatusAuthorized) {
            [self replySpeech:requestId text:@"" error:@"Allow Speech Recognition for Athena in iOS Settings."];
            return;
        }
        [self runSpeechFile:path requestId:requestId];
    }];
}

- (void)deliverShare {
    if (!self.pendingShare.length || !self.server.length || !self.web.URL) return;
    if (![self.web.URL.absoluteString hasPrefix:self.server]) return;
    NSString *value = self.pendingShare;
    self.pendingShare = nil;
    NSData *data = [value dataUsingEncoding:NSUTF8StringEncoding];
    NSString *encoded = [data base64EncodedStringWithOptions:0];
    NSString *js = [NSString stringWithFormat:@"(function(){try{var t=decodeURIComponent(escape(atob('%@')));if(window.__athenaShare)window.__athenaShare(t);}catch(e){}})()", encoded];
    [self.web evaluateJavaScript:js completionHandler:nil];
}

- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)nav {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    if (self.server) {
        [[NSUserDefaults standardUserDefaults] setObject:self.pin forKey:@"phonePin"];
        [[NSUserDefaults standardUserDefaults] setObject:self.server forKey:@"phoneAddress"];
        [self deliverShare];
    }
}

- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    CGRect bounds = [UIScreen mainScreen].bounds;
    self.window = [[UIWindow alloc] initWithFrame:bounds];
    UIViewController *root = [UIViewController new];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    WKUserContentController *controller = [WKUserContentController new];
    [controller addScriptMessageHandler:self name:@"athenaSpeech"];
    config.userContentController = controller;
    config.applicationNameForUserAgent = @"Mobile AthenaCompanion/1.6";
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = 0;
    self.web = [[WKWebView alloc] initWithFrame:bounds configuration:config];
    self.web.navigationDelegate = self;
    self.web.allowsBackForwardNavigationGestures = YES;
    self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.web.opaque = NO;
    self.web.backgroundColor = [UIColor colorWithRed:0.04 green:0.035 blue:0.098 alpha:1];
    root.view = self.web;
    root.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
    self.window.rootViewController = root;
    [self.window makeKeyAndVisible];
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:@"phoneAddress"];
    self.pin = [[NSUserDefaults standardUserDefaults] stringForKey:@"phonePin"];
    if (saved.length) [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:saved]]];
    else [self showSetup:NO];
    return YES;
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    NSString *address = url.absoluteString;
    if (!action.targetFrame.isMainFrame) { decide(WKNavigationActionPolicyCancel); return; }
    if ([address hasPrefix:@"athena://share?"]) {
        decide(WKNavigationActionPolicyCancel);
        NSRange marker = [address rangeOfString:@"text="];
        if (marker.length) {
            NSString *value = [address substringFromIndex:marker.location + marker.length];
            NSRange amp = [value rangeOfString:@"&"];
            if (amp.length) value = [value substringToIndex:amp.location];
            value = [[value stringByReplacingOccurrencesOfString:@"+" withString:@" "] stringByRemovingPercentEncoding];
            if (value.length) {
                self.pendingShare = value.length > 20000 ? [value substringToIndex:20000] : value;
                [self deliverShare];
            }
        }
        return;
    }
    if ([address isEqualToString:@"athena-setup://change"]) {
        decide(WKNavigationActionPolicyCancel);
        [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"phoneAddress"];
        [self showSetup:NO];
        return;
    }
    if (!self.server && ([address isEqualToString:@"about:blank"] ||
                         [address isEqualToString:@"https://setup.athena.invalid/"])) {
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    // The one-time pairing fragment must never be saved as the reconnect address.
    NSRange match = [address rangeOfString:@"^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?/(#pair=[0-9]{8}(&pin=[a-f0-9]{64})?)?$"
                                   options:NSRegularExpressionSearch];
    if (!match.length || match.length != address.length || !url.host.length ||
        (url.port && (url.port.integerValue < 1 || url.port.integerValue > 65535 ||
                      url.port.integerValue == 47831))) {
        decide(WKNavigationActionPolicyCancel);
        return;
    }
    NSRange fragment = [address rangeOfString:@"#pair=" options:0];
    NSString *root = fragment.length ? [address substringToIndex:fragment.location] : address;
    if (self.server && ![self.server isEqualToString:root]) {
        decide(WKNavigationActionPolicyCancel);
        return;
    }
    NSRange marker = [address rangeOfString:@"&pin=" options:0];
    if (!self.server && marker.length) self.pin = [address substringFromIndex:marker.location+marker.length];
    self.server = root;
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    [self performSelector:@selector(connectionTimeout) withObject:nil afterDelay:12];
    decide(WKNavigationActionPolicyAllow);
}

- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (self.server && error.code != NSURLErrorCancelled) [self showSetup:YES];
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (self.server && error.code != NSURLErrorCancelled) [self showSetup:YES];
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationResponse:(WKNavigationResponse *)response
 decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
    if (response.isForMainFrame && [response.response isKindOfClass:[NSHTTPURLResponse class]] &&
        ((NSHTTPURLResponse *)response.response).statusCode >= 400) {
        decide(WKNavigationResponsePolicyCancel);
        [self showSetup:YES];
        return;
    }
    decide(WKNavigationResponsePolicyAllow);
}
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([Companion class]));
    }
}
