#if __has_include(<UIKit/UIKit.h>)
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#else
#import "Interfaces.h"
#endif

@interface Companion : UIResponder <UIApplicationDelegate, WKNavigationDelegate>
@property(nonatomic,strong) UIWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,copy) NSString *page;
@property(nonatomic,copy) NSString *server;
@end

@implementation Companion
- (void)showSetup:(BOOL)failed {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    self.server = nil;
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

- (void)connectionTimeout {
    if (self.server) [self showSetup:YES];
}

- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)nav {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    if (self.server) [[NSUserDefaults standardUserDefaults] setObject:self.server forKey:@"phoneAddress"];
}

- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    CGRect bounds = [UIScreen mainScreen].bounds;
    self.window = [[UIWindow alloc] initWithFrame:bounds];
    UIViewController *root = [UIViewController new];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.applicationNameForUserAgent = @"Mobile AthenaCompanion/1.1";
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
    if (saved.length) [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:saved]]];
    else [self showSetup:NO];
    return YES;
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    NSString *address = url.absoluteString;
    if (!action.targetFrame.isMainFrame) { decide(WKNavigationActionPolicyCancel); return; }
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
    NSRange match = [address rangeOfString:@"^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?/(#pair=[0-9]{8})?$"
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
