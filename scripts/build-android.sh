#!/usr/bin/env bash
# Release APK: prebuild (config plugins: telephony, notifications, signing) → Gradle → secret scan.
set -euo pipefail
# Same tools whatever shell starts it (CocoaPods needs UTF-8; Gradle needs the SDK and Java 17).
export LANG="${LANG:-en_US.UTF-8}" LC_ALL="${LC_ALL:-en_US.UTF-8}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 17 2>/dev/null || true)}"
cd "$(dirname "$0")/.."
mkdir -p logs
LOG="logs/build-android-$(date +%Y%m%d-%H%M%S).log"
set -a; [ -f .env ] && . ./.env; [ -f apps/mobile/.env ] && . apps/mobile/.env; set +a
( cd apps/mobile && npx expo prebuild -p android --clean --no-install && cd android && ./gradlew assembleRelease --no-daemon ) 2>&1 | tee "$LOG"
APK=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
ls -lh "$APK"
node scripts/check-bundle-secrets.mjs 2>&1 | tee -a "$LOG"
echo "APK: $APK  (install with: npm run install:apk)"
