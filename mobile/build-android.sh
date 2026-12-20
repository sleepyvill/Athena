#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
sdk="${ANDROID_HOME:-$PWD/.local/mobile-sdk}"
tools="${BUILD_TOOLS:-$sdk/build-tools/35.0.0}"
platform="${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}"
[[ -e "$tools/d8" ]] || tools="$sdk/android-15"
[[ -e "$platform" ]] || platform="$sdk/android-35/android.jar"
out="$PWD/.local/packages"
mkdir -p "$out"
tmp=$(mktemp -d "$PWD/.local/build-android.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets,res/drawable-xxxhdpi}
python3 mobile/landing.py "$tmp/assets/connect.html"
cp public/icon-192.png "$tmp/res/drawable-xxxhdpi/icon.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/icons.zip"
"$tools/aapt2" link -o "$tmp/base.apk" -I "$platform" --manifest mobile/android/AndroidManifest.xml -A "$tmp/assets" "$tmp/icons.zip"
javac -encoding UTF-8 --release 8 -classpath "$platform" -d "$tmp/classes" mobile/android/Athena.java
"$tools/d8" --min-api 26 --release --lib "$platform" --output "$tmp/dex" "$tmp"/classes/app/athenavoice/companion/*.class
(cd "$tmp/dex" && "$tools/aapt" add "$tmp/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
keys="$PWD/.local/android-signing"
mkdir -p "$keys"
if [[ ! -f "$keys/release.p12" ]]; then
  openssl rand -hex 32 > "$keys/password"
  keytool -genkeypair -alias athena -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Athena Companion' -keystore "$keys/release.p12" -storetype PKCS12 -storepass:file "$keys/password"
fi
"$tools/apksigner" sign --ks "$keys/release.p12" --ks-pass "file:$keys/password" --out "$out/Athena.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose "$out/Athena.apk"
"$tools/zipalign" -c 4 "$out/Athena.apk"
