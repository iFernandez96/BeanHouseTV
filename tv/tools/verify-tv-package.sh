#!/usr/bin/env bash
set -euo pipefail

wgt="${1:?Usage: verify-tv-package.sh path/to/BeanHouseTV.wgt [clean-payload.sha256]}"
expected_manifest="${2:-}"
expected_author_fingerprint="${TV_EXPECTED_AUTHOR_FINGERPRINT:-}"
expected_distributor_fingerprint="${TV_EXPECTED_DISTRIBUTOR_FINGERPRINT:-}"
[ -f "$wgt" ] || { echo "Package not found: $wgt" >&2; exit 2; }
[ -z "$expected_manifest" ] || [ -f "$expected_manifest" ] || {
  echo "Payload manifest not found: $expected_manifest" >&2
  exit 2
}
listing="$(unzip -Z1 "$wgt")"
[ -n "$listing" ] || { echo 'Package is empty.' >&2; exit 1; }

duplicates="$(LC_ALL=C sort <<<"$listing" | uniq -d)"
if [ -n "$duplicates" ]; then
  echo 'Package contains duplicate paths:' >&2
  sed 's/^/  /' <<<"$duplicates" >&2
  exit 1
fi

if grep -Eq '(^/|(^|/)\.\.(/|$)|\\)' <<<"$listing"; then
  echo 'Package contains an unsafe path.' >&2
  exit 1
fi

if grep -Eq '(^|/)\.[^/]+(/|$)|(^|/)(build|dist|docs|node_modules|tests|tmp|tools|visual|webUnitTest)/|(^|/)\.buildResult/|master\.png$|\.wgt$' <<<"$listing"; then
  echo 'Package contains a prohibited development artifact.' >&2
  exit 1
fi

required=(
  author-signature.xml signature1.xml
  config.xml index.html css/app.css js/app.js js/ambient-cats.js js/spatial-navigation.js
  assets/cats-wake.gif assets/cats-red-dot.gif assets/cats-playfight.gif assets/cats-settle.gif
  assets/coco-recent-climb.gif assets/panther-library-patrol.gif assets/mushu-transfer-parcel.gif
)
for entry in "${required[@]}"; do
  grep -Fxq "$entry" <<<"$listing" || { echo "Package is missing $entry" >&2; exit 1; }
done

leaf_fingerprint() {
  local signature_entry="$1"
  unzip -p "$wgt" "$signature_entry" \
    | awk '/<X509Certificate>/{capture=1;next}/<\/X509Certificate>/{exit}capture' \
    | tr -d '[:space:]' \
    | base64 -d \
    | openssl x509 -inform DER -noout -fingerprint -sha256 \
    | sed 's/^[^=]*=//'
}

author_fingerprint="$(leaf_fingerprint author-signature.xml)"
distributor_fingerprint="$(leaf_fingerprint signature1.xml)"
if [ -n "$expected_author_fingerprint" ] && [ "$author_fingerprint" != "$expected_author_fingerprint" ]; then
  echo "Unexpected author leaf certificate fingerprint: $author_fingerprint" >&2
  exit 1
fi
if [ -n "$expected_distributor_fingerprint" ] && [ "$distributor_fingerprint" != "$expected_distributor_fingerprint" ]; then
  echo "Unexpected distributor leaf certificate fingerprint: $distributor_fingerprint" >&2
  exit 1
fi

if [ -n "$expected_manifest" ]; then
  expected_paths="$(cut -c67- "$expected_manifest" | sed 's#^\./##' | LC_ALL=C sort)"
  packaged_paths="$(grep -Ev '^(author-signature\.xml|signature1\.xml)$' <<<"$listing" | LC_ALL=C sort)"
  if [ "$expected_paths" != "$packaged_paths" ]; then
    echo 'Package payload paths do not match the clean stage manifest.' >&2
    diff -u <(printf '%s\n' "$expected_paths") <(printf '%s\n' "$packaged_paths") >&2 || true
    exit 1
  fi

  while IFS= read -r manifest_line; do
    expected_sha="${manifest_line%% *}"
    entry="${manifest_line#*  }"
    entry="${entry#./}"
    [[ "$expected_sha" =~ ^[0-9a-f]{64}$ ]] || {
      echo "Invalid SHA-256 manifest line for $entry" >&2
      exit 1
    }
    packaged_sha="$(unzip -p "$wgt" "$entry" | sha256sum | cut -d' ' -f1)"
    if [ "$packaged_sha" != "$expected_sha" ]; then
      echo "Package payload hash mismatch: $entry" >&2
      exit 1
    fi
  done <"$expected_manifest"
else
  echo 'WARNING: no clean-stage manifest supplied; payload provenance was not checked.' >&2
fi

identity_note='valid signing certificate structure'
[ -n "$expected_author_fingerprint" ] && [ -n "$expected_distributor_fingerprint" ] && identity_note='expected local signing certificates'
printf 'Verified %s (%s files, %s bytes, %s)\n' "$wgt" "$(wc -l <<<"$listing")" "$(wc -c <"$wgt" | tr -d '[:space:]')" "$identity_note"
