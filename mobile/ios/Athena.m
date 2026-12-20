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
    self.server = nil;
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:@"phoneAddress"];
    NSString *html = [self.page stringByReplacingOccurrencesOfString:@"__ADDRESS__" withString:saved ?: @""];
    html = [html stringByReplacingOccurrencesOfString:@"__FAILED__" withString:failed ? @"yes" : @"no"];
    [self.web loadHTMLString:html baseURL:nil];
}

- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    CGRect bounds = [UIScreen mainScreen].bounds;
    self.window = [[UIWindow alloc] initWithFrame:bounds];
    UIViewController *root = [UIViewController new];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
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
    NSString *path = [[NSBundle mainBundle] pathForResource:@"connect" ofType:@"html"];
    self.page = [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:NULL];
    [self.window makeKeyAndVisible];
    [self showSetup:NO];
    return YES;
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    NSString *address = url.absoluteString;
    if (!action.targetFrame.isMainFrame) { decide(WKNavigationActionPolicyCancel); return; }
    if ([address isEqualToString:@"about:blank"]) {
        self.server = nil;
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    // Only accept an HTTPS origin with no path, credentials, query or desktop key.
    NSRange match = [address rangeOfString:@"^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?/$"
                                   options:NSRegularExpressionSearch];
    if (!match.length || match.length != address.length || !url.host.length ||
        (url.port && (url.port.integerValue < 1 || url.port.integerValue > 65535 ||
                      url.port.integerValue == 47831)) ||
        (self.server && ![self.server isEqualToString:address])) {
        decide(WKNavigationActionPolicyCancel);
        return;
    }
    self.server = address;
    [[NSUserDefaults standardUserDefaults] setObject:address forKey:@"phoneAddress"];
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
