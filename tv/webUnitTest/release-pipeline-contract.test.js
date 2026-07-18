'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('release identity is consistently 0.7.0 across the active TV surfaces', () => {
  const config = read('config.xml');
  const app = read('js/app.js');
  assert.match(config, /<widget[^>]+version="0\.7\.0"/);
  assert.doesNotMatch(app, /0\.6\.3/);
  for (const contract of [
    "appVersion:'0.7.0'",
    "app_version:'0.7.0'",
    "version:'0.7.0'",
    '<span>0.7.0</span>'
  ]) assert.ok(app.includes(contract), `missing active release identity: ${contract}`);
});

test('stage and package normalize time from SOURCE_DATE_EPOCH or the release commit', () => {
  const stage = read('tools/stage-tv-build.sh');
  const deploy = read('tools/deploy-tv.sh');
  assert.match(stage, /SOURCE_DATE_EPOCH/);
  assert.match(stage, /git -C "\$root" show -s --format=%ct HEAD/);
  assert.match(stage, /touch -h -d "@\$source_date_epoch"/);
  assert.match(deploy, /export TZ=UTC/);
  assert.match(deploy, /BeanHouseTV-reproducible\.wgt/);
  assert.match(deploy, /zip -X -q "\$deterministic_wgt" -@/);
});

test('release verification is exact and rejects recursive or ambiguous packages', () => {
  const deploy = read('tools/deploy-tv.sh');
  const verify = read('tools/verify-tv-package.sh');
  assert.match(deploy, /beanhouse-tv-payload\.XXXXXX/);
  assert.match(deploy, /verify-tv-package\.sh" "\$wgt" "\$payload_manifest"/);
  assert.match(verify, /uniq -d/);
  assert.match(verify, /\.buildResult/);
  assert.match(verify, /author-signature\.xml signature1\.xml/);
  assert.match(verify, /TV_EXPECTED_AUTHOR_FINGERPRINT/);
  assert.match(verify, /TV_EXPECTED_DISTRIBUTOR_FINGERPRINT/);
  assert.match(verify, /leaf_fingerprint/);
  assert.match(verify, /Package payload paths do not match the clean stage manifest/);
  assert.match(verify, /Package payload hash mismatch/);
});

test('device contact requires install mode and public-orchestrator authorization', () => {
  const deploy = read('tools/deploy-tv.sh');
  const boundary = deploy.indexOf('# --- Device contact only behind an explicit --install flag');
  const firstSdbContact = deploy.indexOf('"$sdb" connect');
  const authorization = deploy.indexOf('BEANHOUSE_PUBLIC_ORCHESTRATOR');
  assert.ok(boundary >= 0 && authorization > boundary && firstSdbContact > authorization);
  assert.match(deploy, /TV_AUTHORIZATION_FILE/);
  assert.match(deploy, /artifactSha256 === expectedHash/);
  assert.match(deploy, /expiresAt - Date\.now\(\) <= 15 \* 60 \* 1000/);
  assert.doesNotMatch(deploy, /TV_ADDR:-[^}]+/);
  assert.doesNotMatch(deploy, /TIZEN_CERT_PROFILE:-[^}]+/);
});
