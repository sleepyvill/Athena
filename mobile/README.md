# Athena phone companions

The Android APK and iPhone IPA bundle an offline setup page and open your own Athena interface in the system web view. They require a running PC with [phone sync](../README.md#phone-sync) enabled and a private HTTPS address verified by QR code or the phone’s trust store. No model, host address, token or pairing code is built into either package.

## Connect

1. Open **Devices → Phone sync** on your computer. On your trusted home network, select your Wi-Fi or Ethernet adapter and choose **Enable phone sync & show QR**. Use the companion scanner in version 1.2 or newer for this mode. For browser pairing or manual addresses, use a trusted certificate as described in the main README.
2. Install **Athena.apk** on Android 8 or later with an up-to-date System WebView. For iPhone, import **Athena.ipa** into a sideloading tool that signs and provisions the app for your device. The ARM64 build targets iOS 15 and later. Its ad hoc signature alone cannot install it on a stock iPhone.
3. On your PC choose **Devices → Phone sync → Create pairing QR code**. In the companion tap **Scan QR code**, grant camera access and scan your PC’s code. Confirm the displayed address with **Pair with this PC**. Each code works once for two minutes. QR frames are processed on the phone.
4. On iPhone you can also take a photo of the code inside setup. With a trusted certificate you can alternatively paste the HTTPS pairing link, or type the PC's phone address and enter the eight digits manually. Never enter the desktop link or key. Scanning with the system camera pairs the web browser separately.
5. The app automatically reconnects on launch. Use **Settings → Change PC** or the link on the pairing screen to switch computers. After a connection failure, check the private network and certificate. Selecting a different PC does not revoke existing access. Revoke old pairings under **Devices → Phone sync** on the original PC.

6. Tap the paperclip for [screenshots, media, live voice and independent chat](../README.md#connect-a-conversation-or-send-media). Install version 1.3 or newer on Android to use the file picker.

## Version 1.4

- **Android share sheet** — share text or a link from any app to **Athena → Save to Athena**. When connected, the text is saved to the shared Inbox (links are fetched by the PC) and Inbox opens.
- **iPhone Shortcuts** — open `athena://share?text=…` (URL-encoded text) to save a note or link to the Inbox through the same hook. Add it as a Shortcut action from the Share Sheet or a widget.
- Both companions bumped to 1.4 (Android versionCode 5, iOS bundle 5). The in-app recorder and pairing flow are unchanged.
- **1.5** rebuilds the same share bridge on Android versionCode 6 / iOS bundle 6 and matches the Athena 1.5 release. All new assistant features (journal, feeds, push, ambient capture, overlay) load from your PC, so keep the PC host updated.
- **1.6 (iOS bundle 7)** adds on-device speech recognition: tapping the mic records a short clip, the native `SFSpeechRecognizer` bridge transcribes it locally with Apple's on-device model (`requiresOnDeviceRecognition = YES`), then the text goes to your PC for the reply. The first tap asks for Speech Recognition permission. Toggle it in Settings → Voice & conversation. It does not bundle a local LLM; chat, TTS and wake models still run on your PC.

Keep the app in the foreground during voice conversations. Background wake listening and screen capture depend on OS and web view capabilities. The iPhone build must be signed for your device. Browser tests alone cannot verify a particular iPhone or signing service.

## Build from the project root

Run `npm ci` first to install the bundled jsQR decoder. Both scripts require Python 3 and FFmpeg. The output directory is `.local/packages/`.

- Android requires JDK 17, Android platform 35, Build Tools 35.0.0, and OpenSSL. Set `ANDROID_HOME` to the SDK, put the JDK on PATH, and run `bash mobile/build-android.sh`. Back up `.local/android-signing/` privately for future updates. Another signing key requires uninstalling the old APK.
- iOS uses the iPhoneOS SDK with Xcode on macOS. The Linux cross-build requires Clang and ld64.lld and uses the public interface declarations in `ios/Interfaces.h`. Run `python3 mobile/build-ios.py`. No Apple account credentials are used during packaging. Test on a signed device before relying on it.
- Run `python3 mobile/verify.py` to check package contents and compare the bundled connection pages. The Android build also runs apksigner and zipalign checks.
