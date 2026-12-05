#!/usr/bin/env bash
# deploy-tv.sh — fail-closed stage -> build -> package -> verify -> hash pipeline
# for the BeanHouse TV widget (perf-audit tizen-platform DEP-1/DEP-3).
#
# Usage:
#   tools/deploy-tv.sh            # stage, build, package, verify, hash, log. No device contact.
#   tools/deploy-tv.sh --install  # requires an explicit, short-lived authorization file.
#
# The widget is staged with tools/stage-tv-build.sh (prohibited-artifact guard),
# built and packaged INSIDE the stage dir (never the repo root), renamed to a
# space-free filename (TV-side install does not quote the package path), and
# verified with tools/verify-tv-package.sh before it can ever reach `install`.
# The version in config.xml must match every hardcoded appVersion/app_version
# literal in js/app.js or the build aborts (DEP-3).
#
# TIZEN_CLI and TIZEN_CERT_PROFILE are required. Device-related values have no
# defaults and are read only after both --install and orchestrator authorization.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tizen="${TIZEN_CLI:-}"
profile="${TIZEN_CERT_PROFILE:-}"
app_id="uyFx2sjYOv.BeanHouseTV"
stage="$root/.tv-build-stage"
archive_dir="$root/.tv-artifacts"
source_date_epoch="${SOURCE_DATE_EPOCH:-}"

if [ -z "$source_date_epoch" ]; then
  source_date_epoch="$(git -C "$root" show -s --format=%ct HEAD)"
fi
[[ "$source_date_epoch" =~ ^[0-9]+$ ]] || {
  echo "SOURCE_DATE_EPOCH must be a non-negative integer." >&2
  exit 2
}
export SOURCE_DATE_EPOCH="$source_date_epoch"
export TZ=UTC
export LC_ALL=C

do_install=0
case "${1:-}" in
  "") ;;
  --install) do_install=1 ;;
  *) echo "Usage: tools/deploy-tv.sh [--install]" >&2; exit 2 ;;
esac

[ -n "$tizen" ] && [ -x "$tizen" ] || { echo "Set TIZEN_CLI to an executable Tizen CLI." >&2; exit 1; }
[ -n "$profile" ] || { echo "Set TIZEN_CERT_PROFILE to a locally configured signing profile." >&2; exit 1; }
command -v zip >/dev/null 2>&1 || { echo "zip is required for deterministic WGT repacking." >&2; exit 1; }

# --- DEP-3: version consistency between config.xml and js/app.js -------------
config_version="$(sed -n 's/.*<widget[^>]* version="\([^"]*\)".*/\1/p' "$root/config.xml")"
[ -n "$config_version" ] || { echo "Could not read widget version from config.xml." >&2; exit 1; }

js_versions="$(grep -oE "app_?[vV]ersion:(item\.app_version\|\|)?'[^']+'" "$root/js/app.js" \
  | grep -oE "'[^']+'" | tr -d "'" | sort -u)"
[ -n "$js_versions" ] || { echo "No appVersion/app_version literal found in js/app.js; cannot verify version consistency." >&2; exit 1; }
while IFS= read -r v; do
  if [ "$v" != "$config_version" ]; then
    echo "Version drift: config.xml is $config_version but js/app.js hardcodes $v. Fix js/app.js before deploying." >&2
    exit 1
  fi
done <<<"$js_versions"

# --- E2: complete host unit-test gate (webUnitTest/*.test.js, no device contact)
# Nothing else runs these, so a green deploy previously only meant "the .wgt
# packaged," not "the app logic still works." Fail closed before staging.
# Set DEPLOY_TV_SKIP_TESTS=1 only for an emergency package of a known-good tree.
if [ "${DEPLOY_TV_SKIP_TESTS:-0}" = "1" ]; then
  echo "WARNING: skipping TV unit-test gate (DEPLOY_TV_SKIP_TESTS=1)." >&2
else
  "$root/tools/run-tests.sh" || { echo "TV unit tests failed; refusing to build. Set DEPLOY_TV_SKIP_TESTS=1 to override." >&2; exit 1; }
fi

# --- Stage (prohibited-artifact guard lives in stage-tv-build.sh) ------------
"$root/tools/stage-tv-build.sh" "$stage" >/dev/null

# Capture the clean, pre-build payload outside the stage. The package verifier
# later requires the signed WGT to contain exactly these files and bytes plus
# the two Tizen signature documents.
payload_manifest="$(mktemp "${TMPDIR:-/tmp}/beanhouse-tv-payload.XXXXXX")"
cleanup_payload_manifest() { rm -f "$payload_manifest"; }
trap cleanup_payload_manifest EXIT
(cd "$stage" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"$payload_manifest"
[ -s "$payload_manifest" ] || { echo "Clean stage payload manifest is empty." >&2; exit 1; }

# --- Build + package inside the stage dir, never the repo root ---------------
(cd "$stage" && "$tizen" build-web -- . >/dev/null)

# build-web recreates the payload under .buildResult with current mtimes.
# Normalize it before signing; after package creates the two signature files,
# normalize and repack once more because the Tizen CLI timestamps those files
# at signing time even when every input timestamp is stable.
find "$stage/.buildResult" -depth -exec touch -h -d "@$source_date_epoch" {} +
(cd "$stage" && "$tizen" package -t wgt -s "$profile" -- .buildResult >/dev/null)

built="$(find "$stage/.buildResult" -maxdepth 1 -name '*.wgt' | head -n 1)"
[ -n "$built" ] || { echo "tizen package produced no .wgt in $stage/.buildResult." >&2; exit 1; }

find "$stage/.buildResult" -depth -exec touch -h -d "@$source_date_epoch" {} +
deterministic_wgt="$stage/BeanHouseTV-reproducible.wgt"
rm -f "$deterministic_wgt"
(cd "$stage/.buildResult" && find . -type f ! -name '*.wgt' ! -name '.manifest.tmp' -print | sed 's|^\./||' \
  | sort | zip -X -q "$deterministic_wgt" -@)
[ -s "$deterministic_wgt" ] || { echo "Deterministic WGT repack produced no artifact." >&2; exit 1; }
mv "$deterministic_wgt" "$built"

# --- Space-free filename: TV-side install does not quote the package path ----
safe_name="$(basename "$built" | tr -d ' ')"
wgt="$stage/.buildResult/$safe_name"
[ "$built" = "$wgt" ] || mv "$built" "$wgt"

# --- Verify (mandatory, fail-closed) ------------------------------------------
"$root/tools/verify-tv-package.sh" "$wgt" "$payload_manifest" || { echo "Package verification failed; refusing to continue." >&2; exit 1; }

# --- Hash + deploy log ---------------------------------------------------------
sha="$(sha256sum "$wgt" | cut -d' ' -f1)"
mkdir -p "$archive_dir"
archive="$archive_dir/BeanHouseTV-${config_version}-${sha}.wgt"
if [ ! -f "$archive" ]; then cp -p "$wgt" "$archive"; fi
archive_sha="$(sha256sum "$archive" | cut -d' ' -f1)"
[ "$archive_sha" = "$sha" ] || { echo "Archived widget hash mismatch; refusing to continue." >&2; exit 1; }
printf 'Version %s\nSOURCE_DATE_EPOCH %s\nSHA-256 %s\nArtifact %s\nArchive %s\n' "$config_version" "$source_date_epoch" "$sha" "$wgt" "$archive"

# --- Device contact only behind an explicit --install flag --------------------
if [ "$do_install" -eq 0 ]; then
  echo "Stopping before device contact. Installation requires the public release orchestrator."
  exit 0
fi

authorization_file="${TV_AUTHORIZATION_FILE:-}"
[ "${BEANHOUSE_PUBLIC_ORCHESTRATOR:-0}" = "1" ] || { echo "Refusing direct installation: invoke through the public release orchestrator." >&2; exit 3; }
[ -n "$authorization_file" ] && [ -f "$authorization_file" ] || { echo "TV_AUTHORIZATION_FILE is required for installation." >&2; exit 3; }
[ "$(stat -c %u "$authorization_file" 2>/dev/null || stat -f %u "$authorization_file")" = "$(id -u)" ] || { echo "Authorization file is not owned by the current user." >&2; exit 3; }
mode_bits="$(stat -c %a "$authorization_file" 2>/dev/null || stat -f %Lp "$authorization_file")"
case "$mode_bits" in 400|600) ;; *) echo "Authorization file permissions must be 0400 or 0600." >&2; exit 3 ;; esac
node - "$authorization_file" "$sha" <<'NODE' || exit 3
const fs = require('fs');
const [file, expectedHash] = process.argv.slice(2);
let authorization;
try { authorization = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { process.exit(1); }
const valid = authorization && authorization.schema === 1 &&
  authorization.component === 'tv' && authorization.action === 'deploy' &&
  authorization.artifactSha256 === expectedHash &&
  typeof authorization.nonce === 'string' && authorization.nonce.length >= 24 &&
  Number.isFinite(authorization.expiresAt) && Date.now() < authorization.expiresAt &&
  authorization.expiresAt - Date.now() <= 15 * 60 * 1000;
if (!valid) process.exit(1);
NODE
sdb="${SDB_CLI:-}"
tv_addr="${TV_ADDR:-}"
[ -n "$sdb" ] && [ -x "$sdb" ] || { echo "Set SDB_CLI to an executable path." >&2; exit 3; }
[ -n "$tv_addr" ] || { echo "TV_ADDR is required for an authorized installation." >&2; exit 3; }
"$sdb" connect "$tv_addr"
"$sdb" devices | grep -q "$tv_addr" || { echo "TV $tv_addr did not appear in sdb devices; aborting install." >&2; exit 1; }
"$tizen" install -n "$safe_name" -s "$tv_addr" -- "$stage/.buildResult"
"$tizen" run -p "$app_id" -s "$tv_addr"
