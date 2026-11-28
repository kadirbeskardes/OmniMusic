#!/usr/bin/env bash
set -euo pipefail

if ! command -v keytool >/dev/null 2>&1; then
  echo "[ERROR] 'keytool' not found. Install JDK 17+ first." >&2
  exit 1
fi

if ! command -v base64 >/dev/null 2>&1; then
  echo "[ERROR] 'base64' command not found." >&2
  exit 1
fi

DEFAULT_KEYSTORE_PATH="${HOME}/.omnimusic-keys/omnimusic-release.keystore"
DEFAULT_ALIAS="omnimusic-release"

read -r -p "Keystore path [${DEFAULT_KEYSTORE_PATH}]: " INPUT_PATH
KEYSTORE_PATH="${INPUT_PATH:-$DEFAULT_KEYSTORE_PATH}"
KEYSTORE_PATH="${KEYSTORE_PATH/#\~/$HOME}"

read -r -p "Key alias [${DEFAULT_ALIAS}]: " INPUT_ALIAS
KEY_ALIAS="${INPUT_ALIAS:-$DEFAULT_ALIAS}"

read -r -s -p "Keystore password (min 6 chars): " STORE_PASS
echo
if [ "${#STORE_PASS}" -lt 6 ]; then
  echo "[ERROR] Keystore password must be at least 6 characters." >&2
  exit 1
fi

read -r -s -p "Key password (leave empty to reuse keystore password): " KEY_PASS
echo
if [ -z "$KEY_PASS" ]; then
  KEY_PASS="$STORE_PASS"
elif [ "${#KEY_PASS}" -lt 6 ]; then
  echo "[ERROR] Key password must be at least 6 characters." >&2
  exit 1
fi

trap 'unset STORE_PASS KEY_PASS' EXIT
export STORE_PASS KEY_PASS

read -r -p "Certificate CN (e.g. OmniMusic Release) [OmniMusic Release]: " INPUT_CN
CERT_CN="${INPUT_CN:-OmniMusic Release}"

if [ -e "$KEYSTORE_PATH" ]; then
  echo "[ERROR] Keystore already exists at $KEYSTORE_PATH. Refusing to overwrite." >&2
  exit 1
fi

mkdir -p "$(dirname "$KEYSTORE_PATH")"
chmod 700 "$(dirname "$KEYSTORE_PATH")"

LC_ALL=C keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$KEYSTORE_PATH" \
  -alias "$KEY_ALIAS" \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000 \
  -storepass:env STORE_PASS \
  -keypass:env KEY_PASS \
  -dname "CN=${CERT_CN}, O=OmniMusic, C=TR"

chmod 600 "$KEYSTORE_PATH"

CERT_SHA256="$(
  LC_ALL=C keytool -list -v \
    -keystore "$KEYSTORE_PATH" \
    -alias "$KEY_ALIAS" \
    -storepass:env STORE_PASS \
  | awk '/SHA256:/ { gsub(":", "", $2); print tolower($2); exit }'
)"

if [ "${#CERT_SHA256}" -ne 64 ]; then
  echo "[ERROR] Failed to extract 64-char SHA-256 certificate fingerprint." >&2
  exit 1
fi

BASE64_OUT_PATH="$(dirname "$KEYSTORE_PATH")/android-keystore-base64.txt"
base64 < "$KEYSTORE_PATH" | tr -d '\n' > "$BASE64_OUT_PATH"
chmod 600 "$BASE64_OUT_PATH"

echo
echo "============================================================"
echo "Keystore created (backup this file safely, NEVER commit it!):"
echo "  $KEYSTORE_PATH"
echo "Base64 saved for GitHub Secret (delete after pasting):"
echo "  $BASE64_OUT_PATH"
echo
echo "GitHub Secrets (Settings -> Secrets and variables -> Actions -> Secrets):"
echo "  ANDROID_KEYSTORE_BASE64   = contents of $BASE64_OUT_PATH"
echo "  ANDROID_KEYSTORE_PASSWORD = <your keystore password>"
echo "  ANDROID_KEY_ALIAS         = $KEY_ALIAS"
echo "  ANDROID_KEY_PASSWORD      = <your key password>"
echo "  UPDATES_REPO_TOKEN        = <optional: only if using a separate updates repo>"
echo
echo "GitHub Variables (Settings -> Secrets and variables -> Actions -> Variables):"
echo "  EXPECTED_PROD_CERT_SHA256 = $CERT_SHA256"
echo "  UPDATES_REPO              = <optional: leave empty to use GitHub Releases latest.json>"
echo "============================================================"
