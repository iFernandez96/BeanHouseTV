#!/usr/bin/env bash
# Complete local-only public release gate. This script never contacts a device
# or active runtime and never invokes ADB, SDB, Tizen install/run, or systemctl.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
node_bin="${BEANHOUSE_NODE_BIN:-node}"
release="$root/.local-release/0.7.0"

"$node_bin" --version | grep -Eq '^v22\.' || { echo 'Node 22 is required.' >&2; exit 2; }
node_bin="$(command -v "$node_bin")"
export PATH="$(dirname "$node_bin"):$PATH"
git -C "$root" rev-parse --verify HEAD >/dev/null
[ -z "$(git -C "$root" status --porcelain --untracked-files=all)" ] || { echo 'Public release tree must be clean.' >&2; exit 2; }
"$node_bin" "$root/tools/public-safety-scan.mjs" --git-history
for private_root in \
  39a3476cac5527d667a018f5538ba2213c79140e \
  b831a9cbaaa454f0a901361fd65a61c1cddf7c6f \
  80657e587cf5287128c2595b432478ad0d812f9e; do
  ! git -C "$root" rev-list --all | grep -Fqx "$private_root" || { echo 'An original private commit is reachable.' >&2; exit 2; }
done
if [ "${BEANHOUSE_REQUIRE_PUBLIC_TAGS:-0}" = "1" ]; then
  actual_tags="$(git -C "$root" tag --list | sort)"
  expected_tags="$(printf '%s\n' archive/canonical-0.7.0-public v0.7.0-public | sort)"
  [ "$actual_tags" = "$expected_tags" ] || { echo 'Public tag set differs from the approved tags.' >&2; exit 2; }
fi
"$node_bin" --test "$root/tools/public-release-orchestrator.test.mjs"

(cd "$root/sender" && npm ci --ignore-scripts && npm test && npm run test:browser)

(cd "$root/android" && ./build-apk.sh)
android_first="$(sha256sum "$root/android/build/BeanHouseSender.apk" | cut -d' ' -f1)"
(cd "$root/android" && ./build-apk.sh)
android_second="$(sha256sum "$root/android/build/BeanHouseSender.apk" | cut -d' ' -f1)"
test "$android_first" = "$android_second"

export NODE="$node_bin"
export DEPLOY_TV_SKIP_TESTS=0
export SOURCE_DATE_EPOCH=1784406490
(cd "$root/tv" && ./tools/deploy-tv.sh)
tv_file="$(find "$root/tv/.tv-build-stage/.buildResult" -maxdepth 1 -type f -name '*.wgt' -print -quit)"
tv_first="$(sha256sum "$tv_file" | cut -d' ' -f1)"
(cd "$root/tv" && ./tools/deploy-tv.sh)
tv_file="$(find "$root/tv/.tv-build-stage/.buildResult" -maxdepth 1 -type f -name '*.wgt' -print -quit)"
tv_second="$(sha256sum "$tv_file" | cut -d' ' -f1)"
test "$tv_first" = "$tv_second"

mkdir -p "$release"
cp "$root/android/build/BeanHouseSender.apk" "$release/BeanHouseSender-0.7.0-public-local.apk"
cp "$tv_file" "$release/BeanHouseTV-0.7.0-public-local.wgt"
sender_tree="$(git -C "$root" rev-parse HEAD:sender)"
git -C "$root" archive --format=tar --mtime="@$SOURCE_DATE_EPOCH" "$sender_tree" | gzip -n > "$release/BeanHouseSenderServer-0.7.0-public-source.tar.gz"
source_first="$(sha256sum "$release/BeanHouseSenderServer-0.7.0-public-source.tar.gz" | cut -d' ' -f1)"
git -C "$root" archive --format=tar --mtime="@$SOURCE_DATE_EPOCH" "$sender_tree" | gzip -n > "$release/BeanHouseSenderServer-0.7.0-public-source-second.tar.gz"
source_second="$(sha256sum "$release/BeanHouseSenderServer-0.7.0-public-source-second.tar.gz" | cut -d' ' -f1)"
test "$source_first" = "$source_second"
rm "$release/BeanHouseSenderServer-0.7.0-public-source-second.tar.gz"

sender_runtime_tmp="$(mktemp -d)"
cleanup_sender_runtime() { [ -z "${sender_runtime_tmp:-}" ] || rm -rf "$sender_runtime_tmp"; }
trap cleanup_sender_runtime EXIT
tar -xzf "$release/BeanHouseSenderServer-0.7.0-public-source.tar.gz" -C "$sender_runtime_tmp"
(cd "$sender_runtime_tmp" && npm ci --ignore-scripts --omit=dev)
tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner -C "$sender_runtime_tmp" -cf - . | gzip -n > "$release/BeanHouseSenderServer-0.7.0-public-runtime.tar.gz"
runtime_first="$(sha256sum "$release/BeanHouseSenderServer-0.7.0-public-runtime.tar.gz" | cut -d' ' -f1)"
rm -rf "$sender_runtime_tmp"
sender_runtime_tmp="$(mktemp -d)"
tar -xzf "$release/BeanHouseSenderServer-0.7.0-public-source.tar.gz" -C "$sender_runtime_tmp"
(cd "$sender_runtime_tmp" && npm ci --ignore-scripts --omit=dev)
tar --sort=name --mtime='UTC 1970-01-01' --owner=0 --group=0 --numeric-owner -C "$sender_runtime_tmp" -cf - . | gzip -n > "$release/BeanHouseSenderServer-0.7.0-public-runtime-second.tar.gz"
runtime_second="$(sha256sum "$release/BeanHouseSenderServer-0.7.0-public-runtime-second.tar.gz" | cut -d' ' -f1)"
test "$runtime_first" = "$runtime_second"
rm "$release/BeanHouseSenderServer-0.7.0-public-runtime-second.tar.gz"
rm -rf "$sender_runtime_tmp"
sender_runtime_tmp=""

(cd "$release" && sha256sum \
  BeanHouseSender-0.7.0-public-local.apk \
  BeanHouseSenderServer-0.7.0-public-source.tar.gz \
  BeanHouseSenderServer-0.7.0-public-runtime.tar.gz \
  BeanHouseTV-0.7.0-public-local.wgt > SHA256SUMS)
if [ "${BEANHOUSE_BOOTSTRAP_MANIFEST:-0}" = "1" ]; then
  echo 'Candidate bootstrap complete; create and review the public manifest, then rerun without BEANHOUSE_BOOTSTRAP_MANIFEST.'
  cat "$release/SHA256SUMS"
  exit 0
fi
"$node_bin" "$root/tools/public-release-orchestrator.mjs" --dry-run --artifacts-dir "$release"
[ -z "$(git -C "$root" status --porcelain --untracked-files=all)" ] || { echo 'Verification changed the public release tree.' >&2; exit 2; }
echo "Public release gate passed:"
cat "$release/SHA256SUMS"
