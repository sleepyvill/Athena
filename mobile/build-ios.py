"""Create a device IPA for re-signing, using Xcode on macOS or LLVM on Linux."""
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import zipfile

run = subprocess.check_call
out = Path('.local/packages')
out.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir='.local') as temp:
    build = Path(temp)
    app = build / 'Payload/Athena.app'
    app.mkdir(parents=True)
    executable = app / 'Athena'
    compile_flags = ['-fobjc-arc','-fblocks','-Oz','mobile/ios/Athena.m']
    if sys.platform == 'darwin':
        run(['xcrun','--sdk','iphoneos','clang','-arch','arm64','-miphoneos-version-min=15.0',
             *compile_flags,'-framework','Foundation','-framework','Security','-framework','UIKit','-framework','WebKit',
             '-framework','Speech','-o',executable])
    else:
        obj = build / 'main.o'
        run(['clang','-target','arm64-apple-ios15.0',*compile_flags,'-c','-o',obj])
        # Public imports only. Use two-level binding and reject unresolved symbols.
        libs = {
            '/usr/lib/libSystem.B.dylib': ['dyld_stub_binder','_CC_SHA256','___stack_chk_guard','___stack_chk_fail',
                '__NSConcreteStackBlock','__NSConcreteGlobalBlock',
                '_dispatch_async','_dispatch_get_main_queue'],
            '/usr/lib/libobjc.A.dylib': ['__objc_empty_cache', '_OBJC_METACLASS_$_NSObject'] +
                ['_objc_' + s for s in ('alloc','autoreleasePoolPop','autoreleasePoolPush',
                    'msgSend','release','retain','retainAutoreleasedReturnValue','setProperty_nonatomic_copy',
                    'storeStrong','unsafeClaimAutoreleasedReturnValue','retainAutoreleaseReturnValue',
                    'autoreleaseReturnValue','retainBlock','retainAutorelease','alloc_init')],
            'CoreFoundation': ['___CFConstantStringClassReference','_CFRelease','_CFDataGetLength','_CFDataGetBytePtr'],
            'Security': ['_SecCertificateCopyData','_SecTrustGetCertificateAtIndex'],
            'Foundation': ['_NSStringFromClass','_NSTemporaryDirectory'],
            'UIKit': ['_UIApplicationMain','_OBJC_METACLASS_$_UIResponder'],
            'WebKit': [],
            'Speech': []
        }
        for framework,names in [('Foundation','NSURLCredential NSBundle NSHTTPURLResponse NSString NSUserDefaults NSURL NSURLRequest NSObject NSData NSLocale NSDictionary'),
                                ('UIKit','UIColor UIResponder UIScreen UIViewController UIWindow'),
                                ('WebKit','WKWebView WKWebViewConfiguration WKUserContentController WKScriptMessage'),
                                ('Speech','SFSpeechRecognizer SFSpeechURLRecognitionRequest SFSpeechRecognitionResult SFTranscription SFSpeechRecognitionTask')]:
            libs[framework] += ['_OBJC_CLASS_$_' + c for c in names.split()]
        imports = []
        for name, symbols in libs.items():
            path = name if name.startswith('/') else '/System/Library/Frameworks/' + name + '.framework/' + name
            stub = build / (Path(path).name + '.tbd')
            stub.write_text('--- !tapi-tbd\ntbd-version: 4\ntargets: [ arm64-ios ]\ninstall-name: ' + path +
                            '\nexports:\n  - targets: [ arm64-ios ]\n    symbols: [ ' +
                            ', '.join(symbols) + ' ]\n...\n')
            imports.append(stub)
        run(['ld64.lld','-arch','arm64','-platform_version','ios','15.0','17.0','-adhoc_codesign',
             '-o', executable, obj, *imports])
    executable.chmod(0o755)
    run([sys.executable,'mobile/landing.py',app / 'connect.html'])
    for scale in [2,3]:
        run(['ffmpeg','-v','error','-i','public/icon-512.png','-vf',f'scale={scale*60}:-1,format=rgb24',
             '-frames:v','1', app / f'Icon60@{scale}x.png'])
    info = dict(CFBundleDisplayName='Athena',CFBundleName='Athena',CFBundleExecutable='Athena',
                CFBundleIdentifier='app.athenavoice.companion',CFBundleDevelopmentRegion='en',
                CFBundleInfoDictionaryVersion='6.0',CFBundlePackageType='APPL', CFBundleVersion='7',
                CFBundleShortVersionString='1.6', LSRequiresIPhoneOS=True, MinimumOSVersion='15.0',
                CFBundleURLTypes=[{'CFBundleURLName':'app.athenavoice.companion','CFBundleURLSchemes':['athena']}],
                UIDeviceFamily=[1], UIRequiredDeviceCapabilities=['arm64'], UILaunchScreen={},
                CFBundleSupportedPlatforms=['iPhoneOS'], UIUserInterfaceStyle='Dark',
                CFBundleIcons={'CFBundlePrimaryIcon':{'CFBundleIconFiles':['Icon60']}},
                UISupportedInterfaceOrientations=['UIInterfaceOrientationPortrait'],
                NSPhotoLibraryUsageDescription='Choose photos or videos to send to your paired Athena PC.',
                NSPhotoLibraryAddUsageDescription='Save media you choose from your paired PC.',
                NSMicrophoneUsageDescription='Speak to Athena and calibrate wake listening on this phone.',
                NSSpeechRecognitionUsageDescription='Transcribe your voice on this iPhone for Athena using on-device speech recognition.',
                NSCameraUsageDescription='Scan the pairing QR code or share your camera with your Athena PC when you choose.',
                NSLocalNetworkUsageDescription='Connect to the private HTTPS address of your Athena PC.')
    (app/'Info.plist').write_bytes(plistlib.dumps(info))
    ipa = out / 'Athena.ipa'
    with zipfile.ZipFile(ipa,'w',compression=zipfile.ZIP_DEFLATED) as package:
        for file in sorted(app.iterdir()):
            package.write(file,file.relative_to(build))
    print(ipa)
