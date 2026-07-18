#!/usr/bin/env bash
# Local-only production candidate gate. This script never contacts, installs to,
# launches, or restarts the TV, phone, or sender service.
set -euo pipefail

sender="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
root="$(cd "$sender/.." && pwd)"
android="$root/android"
tv="$root/tv"
release="${BEANHOUSE_RELEASE_DIR:-$root/.release-candidates/0.7.0}"
node_executable="${BEANHOUSE_NODE_BIN:-$(command -v node || true)}"
npm_executable="${BEANHOUSE_NPM_BIN:-$(command -v npm || true)}"

[ -d "$root/.git" ] || { echo "Missing public monorepo: $root" >&2; exit 1; }
for component in "$android" "$sender" "$tv"; do
  [ -d "$component" ] || { echo "Missing canonical component: $component" >&2; exit 1; }
done
if [ -n "$(git -C "$root" status --porcelain --untracked-files=no)" ]; then
  echo "Public monorepo has uncommitted tracked changes." >&2
  echo "Commit the reviewed release line before producing candidates." >&2
  exit 1
fi

[ -x "$node_executable" ] || { echo "Node was not found; set BEANHOUSE_NODE_BIN." >&2; exit 1; }
[ -x "$npm_executable" ] || { echo "npm was not found; set BEANHOUSE_NPM_BIN." >&2; exit 1; }
node_dir="$(cd "$(dirname "$node_executable")" && pwd)"
export PATH="$node_dir:$PATH"
node_major="$($node_executable -p 'process.versions.node.split(".")[0]')"
[ "$node_major" = "22" ] || { echo "Node 22.x is required; found $($node_executable --version)." >&2; exit 1; }
grep -Fq 'android:versionCode="20"' "$android/AndroidManifest.xml"
grep -Fq 'android:versionName="0.7.0"' "$android/AndroidManifest.xml"
grep -Fq 'version="0.7.0"' "$tv/config.xml"
grep -Fq '"version": "0.7.0"' "$sender/package.json"

mkdir -p "$release"
for expected_absent in \
  "$release/BeanHouseSender-0.7.0-vc20-production-candidate.apk" \
  "$release/BeanHouseTV-0.7.0-production-candidate.wgt" \
  "$release/BeanHouseSenderServer-0.7.0-source.tar.gz" \
  "$release/SHA256SUMS"; do
  [ ! -e "$expected_absent" ] || { echo "Refusing to overwrite $expected_absent" >&2; exit 1; }
done

echo "[1/6] Sender full Node suite (Node 22.22.0)"
(cd "$sender" && "$npm_executable" test)

echo "[2/6] Sender browser suite"
(cd "$sender" && "$npm_executable" run test:browser)

echo "[3/6] Android full host suite + signed offline build, pass 1"
(cd "$android" && ./build-apk.sh)
android_first="$(sha256sum "$android/build/BeanHouseSender.apk" | cut -d' ' -f1)"

echo "[4/6] Android full host suite + signed offline build, pass 2"
(cd "$android" && ./build-apk.sh)
android_second="$(sha256sum "$android/build/BeanHouseSender.apk" | cut -d' ' -f1)"
[ "$android_first" = "$android_second" ] || {
  echo "Android signed build is not reproducible: $android_first != $android_second" >&2
  exit 1
}

# Tizen packages retain ZIP mtimes. A commit-derived epoch makes repeated builds
# byte-for-byte stable without weakening signature verification.
source_date_epoch="$(git -C "$root" log -1 --format=%ct)"
export SOURCE_DATE_EPOCH="$source_date_epoch"
export TZ=UTC
export LC_ALL=C

echo "[5/6] TV full host suite + signed offline build, pass 1"
(cd "$tv" && ./tools/deploy-tv.sh)
tv_first_path="$(find "$tv/.tv-build-stage/.buildResult" -maxdepth 1 -type f -name '*.wgt' -print -quit)"
tv_first="$(sha256sum "$tv_first_path" | cut -d' ' -f1)"

echo "[6/6] TV full host suite + signed offline build, pass 2"
(cd "$tv" && ./tools/deploy-tv.sh)
tv_second_path="$(find "$tv/.tv-build-stage/.buildResult" -maxdepth 1 -type f -name '*.wgt' -print -quit)"
tv_second="$(sha256sum "$tv_second_path" | cut -d' ' -f1)"
[ "$tv_first" = "$tv_second" ] || {
  echo "TV signed build is not reproducible: $tv_first != $tv_second" >&2
  exit 1
}

cp -p "$android/build/BeanHouseSender.apk" \
  "$release/BeanHouseSender-0.7.0-vc20-production-candidate.apk"
cp -p "$tv_second_path" "$release/BeanHouseTV-0.7.0-production-candidate.wgt"
git -C "$root" archive --format=tar HEAD:sender | gzip -n > \
  "$release/BeanHouseSenderServer-0.7.0-source.tar.gz"

(cd "$release" && sha256sum \
  BeanHouseSender-0.7.0-vc20-production-candidate.apk \
  BeanHouseTV-0.7.0-production-candidate.wgt \
  BeanHouseSenderServer-0.7.0-source.tar.gz > SHA256SUMS)

echo "Local-only production candidates passed all gates:"
cat "$release/SHA256SUMS"
