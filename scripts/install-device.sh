#!/usr/bin/env bash
# Install the Janani release APK onto named wireless ADB devices (mother / asha / all).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK="$ROOT/apps/mobile/android/app/build/outputs/apk/release/app-release.apk"

MOTHER_IP="${MOTHER_DEVICE_IP:-10.0.7.168}"
ASHA_IP="${ASHA_DEVICE_IP:-10.0.7.248}"

if [ ! -f "$APK" ]; then
  echo "APK not found at $APK. Run 'npm run build:apk' first." >&2
  exit 1
fi

install_role() {
  local role="$1"
  local ip="$2"
  local serial
  serial="$(adb devices | awk -v prefix="${ip}:" '$2 == "device" && index($1, prefix) == 1 { print $1; exit }')"

  if [ -z "$serial" ]; then
    echo "ERROR: No connected ADB device found for $role ($ip:*). Check 'adb devices'." >&2
    return 1
  fi

  echo "Installing on $role ($serial)..."
  adb -s "$serial" install -r "$APK"
  echo "Installed on $role ($serial)."
}

TARGET="${1:-all}"
case "$TARGET" in
  mother)
    install_role "mother" "$MOTHER_IP"
    ;;
  asha)
    install_role "asha" "$ASHA_IP"
    ;;
  all)
    install_role "mother" "$MOTHER_IP"
    install_role "asha" "$ASHA_IP"
    ;;
  *)
    echo "Usage: $0 [mother|asha|all]" >&2
    exit 1
    ;;
esac
