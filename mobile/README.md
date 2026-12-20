# Athena phone companions

The Android APK and iPhone IPA bundle an offline setup page and open your own Athena interface in the system web view. They require a running PC with [phone sync](../README.md#phone-sync) enabled and a trusted private HTTPS address. No model, host address, token or pairing code is built into either package.

## Connect

1. Open **Devices → Phone sync** on your computer. If there is no phone address, follow the HTTPS setup in the main README and restart Athena.
2. Install **Athena.apk** on Android 8 or later with an up-to-date System WebView. For iPhone, import **Athena.ipa** into a sideloading tool that signs and provisions the app for your device. The ARM64 build targets iOS 15 and later. Its ad hoc signature alone cannot install it on a stock iPhone.
3. Enter only the private HTTPS phone address, then tap **Connect to Athena**. Never enter the desktop link or key. On the PC select **Create pairing code** and enter that one-time code on the phone.
4. Grant microphone or camera access when you want those features. Keep the app in the foreground during voice conversations. Background wake listening and screen capture depend on OS and web view capabilities.

The connection screen remembers the last address. Android Back or a fresh launch returns to setup. On iPhone you can swipe back or relaunch. Revoke a phone in **Devices → Phone sync** on your PC.

## Build from the project root

Both scripts require Python 3 and FFmpeg. The output directory is `.local/packages/`.

- Android requires JDK 17, Android platform 35, Build Tools 35.0.0, and OpenSSL. Set `ANDROID_HOME` to the SDK, put the JDK on PATH, and run `bash mobile/build-android.sh`. Back up `.local/android-signing/` privately for future updates. Another signing key requires uninstalling the old APK.
- iOS uses the iPhoneOS SDK with Xcode on macOS. The Linux cross-build requires Clang and ld64.lld and uses the public interface declarations in `ios/Interfaces.h`. Run `python3 mobile/build-ios.py`. No Apple account credentials are used during packaging. Test on a signed device before relying on it.
- Run `python3 mobile/verify.py` to check package contents and compare the bundled connection pages. The Android build also runs apksigner and zipalign checks.
