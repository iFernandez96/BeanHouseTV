#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
stage="${1:-$root/.tv-build-stage}"
source_date_epoch="${SOURCE_DATE_EPOCH:-}"

if [ -z "$source_date_epoch" ]; then
  source_date_epoch="$(git -C "$root" show -s --format=%ct HEAD)"
fi
[[ "$source_date_epoch" =~ ^[0-9]+$ ]] || {
  echo "SOURCE_DATE_EPOCH must be a non-negative integer." >&2
  exit 2
}
export SOURCE_DATE_EPOCH="$source_date_epoch"

case "$stage" in
  "$root/.tv-build-stage"|/tmp/beanhouse-tv-build-*) ;;
  *) echo "Refusing to replace an unexpected staging path: $stage" >&2; exit 2 ;;
esac

rm -rf "$stage"
mkdir -p "$stage"
cp "$root/config.xml" "$root/icon.png" "$root/index.html" "$stage/"
cp -R "$root/css" "$root/js" "$root/assets" "$stage/"
rm -f "$stage/assets/beanhouse-cats-master.png"

# Portable form of GNU `find -printf '%P\n'` (BSD find has no -printf; its error
# would make this guard pass silently).
if (cd "$stage" && find . -mindepth 1 -type f -print | sed 's|^\./||') | grep -Eq '(^|/)\.[^/]+(/|$)|(^|/)(build|dist|docs|node_modules|tests|tmp|tools|visual|webUnitTest)/|(^|/)\.buildResult/|master\.png$|\.wgt$'; then
  echo 'Staging contains a prohibited development artifact.' >&2
  exit 1
fi

# Tizen packages DOS timestamps into the WGT. Normalize the clean payload to
# the caller-provided epoch (or the release commit time) so identical source
# and certificate inputs produce the same signed widget bytes.
find "$stage" -depth -exec touch -h -d "@$source_date_epoch" {} +

printf '%s\n' "$stage"
