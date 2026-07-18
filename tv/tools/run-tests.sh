#!/usr/bin/env bash
# Run the full BeanHouseTV host unit suite (webUnitTest/*.test.js).
#
# These are plain node:test files with no device contact, yet nothing in the
# pipeline ran them: there is no package.json in beanhouse-tv, and deploy-tv.sh
# packages without executing them. This runner is the missing gate (E2) and is
# invoked by deploy-tv.sh before it will build a .wgt.
#
# Exit 0 iff every test file exits 0. Override the node binary with $NODE.
set -u

cd "$(dirname "$0")/.." || { echo "run-tests: cannot cd to repo root" >&2; exit 2; }

shopt -s nullglob
tests=(webUnitTest/*.test.js)
if [ ${#tests[@]} -eq 0 ]; then
  echo "run-tests: no webUnitTest/*.test.js files found" >&2
  exit 2
fi

node_bin="${NODE:-node}"
if ! command -v "$node_bin" >/dev/null 2>&1; then
  echo "run-tests: node binary '$node_bin' not found" >&2
  exit 2
fi

total=${#tests[@]}
pass=0
failed=()
log_dir="$(mktemp -d)"
trap 'rm -rf "$log_dir"' EXIT

echo "run-tests: running $total TV unit test file(s) with $node_bin"
for t in "${tests[@]}"; do
  log="$log_dir/$(basename "$t").log"
  if "$node_bin" "$t" >"$log" 2>&1; then
    pass=$((pass + 1))
    printf '  PASS  %s\n' "$t"
  else
    failed+=("$t")
    printf '  FAIL  %s\n' "$t"
    sed 's/^/        /' "$log" | tail -20
  fi
done

echo "run-tests: $pass/$total passed"
if [ ${#failed[@]} -ne 0 ]; then
  echo "run-tests: FAILED files:" >&2
  for f in "${failed[@]}"; do echo "  - $f" >&2; done
  exit 1
fi
echo "run-tests: all TV unit tests passed"
