#!/usr/bin/env bash
# Creates the Android release keystore and writes its settings into the root .env.
# Run once, from the repo root:  npm run keystore:gen
#
# - Needs JDK 17 (brew install --cask zulu@17).
# - Passwords are random and go straight into .env; they are never printed.
# - Refuses to overwrite an existing keystore: an APK signed with a new key cannot
#   update one already installed on a phone (uninstall it first, losing its data).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEYSTORE="$ROOT/credentials/janani-release.keystore"
ALIAS="janani"
ENV_FILE="$ROOT/.env"

if ! JAVA_HOME="$(/usr/libexec/java_home -v 17 2>/dev/null)"; then
  echo "JDK 17 not found. Install it with:  brew install --cask zulu@17" >&2
  exit 1
fi
export JAVA_HOME
KEYTOOL="$JAVA_HOME/bin/keytool"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "No .env at the repo root. Run: npm run setup:env" >&2
  exit 1
fi

if [[ -f "$KEYSTORE" ]]; then
  echo "Keystore already exists: $KEYSTORE"
  echo "Not overwriting it. Delete it yourself only if you really want a new signing key."
  exit 1
fi

mkdir -p "$ROOT/credentials"
umask 077

# PKCS12 keystores use one password for the store and the key.
JANANI_KS_PASS="$(openssl rand -hex 24)"
export JANANI_KS_PASS

"$KEYTOOL" -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$KEYSTORE" \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass:env JANANI_KS_PASS \
  -keypass:env JANANI_KS_PASS \
  -dname "CN=Janani, OU=Janani, O=Janani, L=Chennai, ST=Tamil Nadu, C=IN" >/dev/null 2>&1

chmod 600 "$KEYSTORE"

# Write the four keys into .env (replace existing lines, or append missing ones).
KS_FILE="$KEYSTORE" KS_ALIAS="$ALIAS" ENV_FILE="$ENV_FILE" node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const file = process.env.ENV_FILE;
const want = {
  JANANI_UPLOAD_STORE_FILE: process.env.KS_FILE,
  JANANI_UPLOAD_STORE_PASSWORD: process.env.JANANI_KS_PASS,
  JANANI_UPLOAD_KEY_ALIAS: process.env.KS_ALIAS,
  JANANI_UPLOAD_KEY_PASSWORD: process.env.JANANI_KS_PASS,
};
let text = readFileSync(file, "utf8");
for (const [k, v] of Object.entries(want)) {
  const re = new RegExp(`^${k}=.*$`, "m");
  text = re.test(text) ? text.replace(re, () => `${k}=${v}`) : `${text.replace(/\n?$/, "\n")}${k}=${v}\n`;
}
writeFileSync(file, text, { mode: 0o600 });
'
echo "Created $KEYSTORE (alias: $ALIAS) and saved its settings in .env."
echo
echo "SHA-1 / SHA-256 fingerprints (not secret; Firebase can use them):"
"$KEYTOOL" -list -v -keystore "$KEYSTORE" -alias "$ALIAS" \
  -storepass:env JANANI_KS_PASS 2>/dev/null \
  | grep -E 'SHA1:|SHA256:' | sed 's/^[[:space:]]*/  /'
unset JANANI_KS_PASS
echo
echo "Back up credentials/janani-release.keystore and the JANANI_UPLOAD_* lines of .env"
echo "somewhere safe (a password manager). Without them you cannot ship updates over the installed app."
