#!/usr/bin/env bash
# Simulator build (Release, bundle embedded) → dist/Janani.app. SIM=<udid or name> to pick a simulator.
set -euo pipefail
# Same tools whatever shell starts it (CocoaPods needs UTF-8; Gradle needs the SDK and Java 17).
export LANG="${LANG:-en_US.UTF-8}" LC_ALL="${LC_ALL:-en_US.UTF-8}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 17 2>/dev/null || true)}"
cd "$(dirname "$0")/.."
mkdir -p logs dist
LOG="logs/build-ios-$(date +%Y%m%d-%H%M%S).log"
set -a; [ -f apps/mobile/.env ] && . apps/mobile/.env; set +a
( cd apps/mobile && npx expo prebuild -p ios --no-install && npx pod-install ios && npx expo run:ios --configuration "${CONFIG:-Release}" --no-bundler ${SIM:+--device "$SIM"} ) 2>&1 | tee "$LOG"
APP=$(ls -td ~/Library/Developer/Xcode/DerivedData/Janani-*/Build/Products/*-iphonesimulator/Janani.app 2>/dev/null | head -1)
[ -n "$APP" ] && rm -rf dist/Janani.app && cp -R "$APP" dist/ && echo "Copied to dist/Janani.app"
