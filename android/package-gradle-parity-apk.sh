#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")" && pwd)
INPUT="$ROOT/app/build/outputs/apk/debug/app-debug.apk"
OUTPUT_DIR="$ROOT/app/build/outputs/apk/parity"
UNSIGNED="$OUTPUT_DIR/app-parity-unsigned.apk"
ALIGNED="$OUTPUT_DIR/app-parity-aligned.apk"
OUTPUT="$OUTPUT_DIR/app-parity-debug.apk"
KEYSTORE=${BEANHOUSE_DEBUG_KEYSTORE:-${BEAMTV_DEBUG_KEYSTORE:?Set BEANHOUSE_DEBUG_KEYSTORE to the recovered Kali debug keystore outside Git.}}
SDK=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/.local/share/beanhouse-android-sdk-parity}}
TOOLS="$SDK/build-tools/35.0.0"

for tool in zip "$TOOLS/zipalign" "$TOOLS/apksigner"; do
  if ! command -v "$tool" >/dev/null 2>&1 && [ ! -x "$tool" ]; then
    echo "Required packaging tool is unavailable: $tool" >&2
    exit 1
  fi
done
if [ ! -f "$INPUT" ]; then
  echo "Gradle debug APK is missing: $INPUT" >&2
  exit 1
fi
if [ ! -f "$KEYSTORE" ]; then
  echo "Recovered Kali debug keystore is missing: $KEYSTORE" >&2
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
cp "$INPUT" "$UNSIGNED"
zip -q -d "$UNSIGNED" 'META-INF/*'
"$TOOLS/zipalign" -f -p 4 "$UNSIGNED" "$ALIGNED"
"$TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias androiddebugkey \
  --ks-pass pass:android \
  --key-pass pass:android \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --v4-signing-enabled false \
  --out "$OUTPUT" \
  "$ALIGNED"
"$TOOLS/apksigner" verify --verbose --print-certs "$OUTPUT"
echo "$OUTPUT"
