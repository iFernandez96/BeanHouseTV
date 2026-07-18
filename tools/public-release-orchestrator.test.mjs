import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EXIT, authorizationPhrase, buildPlan, loadManifest, main, verifyAuthorization, verifyCandidates } from './public-release-orchestrator.mjs';

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'beanhouse-public-orchestrator-'));
  const artifacts = path.join(dir, 'artifacts'); await fs.mkdir(artifacts);
  const candidates = {};
  for (const name of ['android', 'senderSource', 'senderRuntime', 'tv']) {
    const file = `${name}.bin`, bytes = Buffer.from(`candidate-${name}`); await fs.writeFile(path.join(artifacts, file), bytes);
    candidates[name] = { file, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  }
  const manifest = { schemaVersion: 1, releaseId: 'beanhouse-0.7.0-public', candidates, physicalChecklist: ['identity', 'controls', 'photo-uhd', 'cleanup'] };
  const manifestFile = path.join(dir, 'manifest.json'); await fs.writeFile(manifestFile, JSON.stringify(manifest), { mode: 0o600 });
  return { dir, artifacts, manifestFile };
}

test('candidate hashes verify', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile); assert.equal((await verifyCandidates(loaded, f.artifacts)).length, 4); });
test('candidate tamper fails closed', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile); await fs.appendFile(path.join(f.artifacts, 'tv.bin'), 'tamper'); await assert.rejects(verifyCandidates(loaded, f.artifacts), /candidate mismatch/); });
test('candidate symlink fails closed', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile), real = path.join(f.artifacts, 'tv-real.bin'), link = path.join(f.artifacts, 'tv.bin'); await fs.rename(link, real); await fs.symlink(real, link); await assert.rejects(verifyCandidates(loaded, f.artifacts), /not a regular file/); });
test('manifest requires exact candidate keys and checklist', async () => { const f = await fixture(), value = JSON.parse(await fs.readFile(f.manifestFile)); delete value.candidates.tv; await fs.writeFile(f.manifestFile, JSON.stringify(value)); await assert.rejects(loadManifest(f.manifestFile), /schema/); });
test('plan is deterministic and local only', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile); assert.deepEqual(buildPlan(loaded.manifest), buildPlan(loaded.manifest)); assert.equal(buildPlan(loaded.manifest).localOnly, true); });
test('authorization is exact and short lived', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile), now = Date.now(), file = path.join(f.dir, 'auth.json'); await fs.writeFile(file, JSON.stringify({ manifestSha256: loaded.hash, phrase: authorizationPhrase(loaded), nonce: 'a'.repeat(32), expiresAt: new Date(now + 60_000).toISOString() }), { mode: 0o600 }); assert.equal((await verifyAuthorization(file, loaded, now)).nonce.length, 32); });
test('expired authorization is rejected', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile), now = Date.now(), file = path.join(f.dir, 'auth.json'); await fs.writeFile(file, JSON.stringify({ manifestSha256: loaded.hash, phrase: authorizationPhrase(loaded), nonce: 'b'.repeat(32), expiresAt: new Date(now - 1).toISOString() }), { mode: 0o600 }); await assert.rejects(verifyAuthorization(file, loaded, now), /expired/); });
test('authorization mode must be exactly 0600', async () => { const f = await fixture(), loaded = await loadManifest(f.manifestFile), now = Date.now(), file = path.join(f.dir, 'auth.json'); await fs.writeFile(file, JSON.stringify({ manifestSha256: loaded.hash, phrase: authorizationPhrase(loaded), nonce: 'c'.repeat(32), expiresAt: new Date(now + 60_000).toISOString() }), { mode: 0o400 }); await assert.rejects(verifyAuthorization(file, loaded, now), /0600/); });
test('execute without authorization stops before private inputs', async () => { const f = await fixture(); assert.equal(await main(['--execute', '--manifest', f.manifestFile, '--artifacts-dir', f.artifacts]), EXIT.AUTHORIZATION); });
test('metadata dry-run needs no artifact or device input', async () => { const f = await fixture(); assert.equal(await main(['--dry-run', '--metadata-only', '--manifest', f.manifestFile]), EXIT.OK); });
test('public orchestrator contains no device process execution', async () => { const source = await fs.readFile(new URL('./public-release-orchestrator.mjs', import.meta.url), 'utf8'); assert.doesNotMatch(source, /child_process|\bspawn\(|\bexecFile\(|\badb\b|\bsdb\b|tizen\s+(?:install|run)|systemctl/); });
