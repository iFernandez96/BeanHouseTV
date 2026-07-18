#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultManifest = path.join(root, 'release', 'public-release-manifest.json');
export const EXIT = Object.freeze({ OK: 0, PREFLIGHT: 2, AUTHORIZATION: 3, PRIVATE_INPUT_REQUIRED: 4 });

export async function sha256(file) { return crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex'); }
export async function loadManifest(file = defaultManifest) {
  const bytes = await fs.readFile(file);
  let manifest;
  try { manifest = JSON.parse(bytes); } catch (error) { throw new Error(`invalid manifest JSON: ${error.message}`); }
  const requiredCandidates = ['android', 'senderRuntime', 'senderSource', 'tv'];
  const candidateKeys = manifest && manifest.candidates && typeof manifest.candidates === 'object' && !Array.isArray(manifest.candidates) ? Object.keys(manifest.candidates).sort() : [];
  if (manifest.schemaVersion !== 1 || manifest.releaseId !== 'beanhouse-0.7.0-public' || candidateKeys.join(',') !== requiredCandidates.sort().join(',') || !Array.isArray(manifest.physicalChecklist) || !manifest.physicalChecklist.length || manifest.physicalChecklist.some(item => typeof item !== 'string' || !item.trim())) throw new Error('invalid public release manifest schema');
  const files = Object.values(manifest.candidates).map(entry => entry && entry.file);
  if (new Set(files).size !== files.length) throw new Error('candidate file names must be unique');
  return { manifest, file: path.resolve(file), hash: crypto.createHash('sha256').update(bytes).digest('hex') };
}
export async function verifyCandidates(loaded, artifactsDir) {
  const verified = [];
  for (const entry of Object.values(loaded.manifest.candidates)) {
    if (!/^[a-f0-9]{64}$/.test(entry.sha256 || '') || !Number.isSafeInteger(entry.size) || entry.size <= 0 || path.basename(entry.file) !== entry.file) throw new Error('invalid candidate metadata');
    const file = path.resolve(artifactsDir, entry.file);
    if (path.relative(path.resolve(artifactsDir), file).startsWith('..')) throw new Error('candidate path escapes artifact directory');
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`candidate is not a regular file: ${entry.file}`);
    const actual = await sha256(file);
    if (stat.size !== entry.size || actual !== entry.sha256) throw new Error(`candidate mismatch: ${entry.file}`);
    verified.push({ file: entry.file, size: stat.size, sha256: actual });
  }
  return verified;
}
export function buildPlan(manifest) {
  return {
    releaseId: manifest.releaseId,
    localOnly: true,
    phases: ['verify-public-manifest', 'verify-local-candidate-hashes', 'verify-private-rollback-inputs', 'require-owner-authorization', 'sender', 'phone-if-authorized-and-version-safe', 'tv', ...manifest.physicalChecklist],
    failurePolicy: 'capture-then-reverse-rollback-and-verify-all-baselines'
  };
}
export function authorizationPhrase(loaded) { return `AUTHORIZE_BEANHOUSE_TV_${loaded.hash.slice(0, 16)}_${loaded.manifest.candidates.tv.sha256.slice(0, 16)}`; }
export async function verifyAuthorization(file, loaded, now = Date.now()) {
  if (!file) throw new Error('authorization file required');
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) throw new Error('authorization file must be private mode 0600');
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error('authorization file must be owned by the current user');
  const value = JSON.parse(await fs.readFile(file, 'utf8'));
  const expiry = Date.parse(value.expiresAt || '');
  if (value.manifestSha256 !== loaded.hash || value.phrase !== authorizationPhrase(loaded) || !/^[a-f0-9]{32}$/.test(value.nonce || '')) throw new Error('authorization is not bound to this manifest');
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + 15 * 60_000) throw new Error('authorization expired or exceeds 15 minutes');
  return value;
}
function parse(argv) {
  const result = { dryRun: true, metadataOnly: false, artifactsDir: path.join(root, '.local-release', '0.7.0') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') result.dryRun = true;
    else if (argv[i] === '--execute') result.dryRun = false;
    else if (argv[i] === '--metadata-only') result.metadataOnly = true;
    else if (argv[i] === '--manifest') result.manifest = argv[++i];
    else if (argv[i] === '--artifacts-dir') result.artifactsDir = argv[++i];
    else if (argv[i] === '--authorization-file') result.authorizationFile = argv[++i];
    else if (argv[i] === '--print-authorization-phrase') result.printPhrase = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return result;
}
export async function main(argv = process.argv.slice(2)) {
  let args, loaded;
  try { args = parse(argv); loaded = await loadManifest(args.manifest || defaultManifest); }
  catch (error) { console.error(error.message); return EXIT.PREFLIGHT; }
  if (args.printPhrase) { console.log(authorizationPhrase(loaded)); return EXIT.OK; }
  let verified = [];
  if (!args.metadataOnly) try { verified = await verifyCandidates(loaded, args.artifactsDir); } catch (error) { console.error(error.message); return EXIT.PREFLIGHT; }
  const output = { mode: args.dryRun ? 'dry-run' : 'execute-request', manifestSha256: loaded.hash, verified, plan: buildPlan(loaded.manifest) };
  if (args.dryRun) { console.log(JSON.stringify(output, null, 2)); return EXIT.OK; }
  try { await verifyAuthorization(args.authorizationFile, loaded); } catch (error) { console.error(error.message); return EXIT.AUTHORIZATION; }
  if (!process.env.BEANHOUSE_PRIVATE_ROLLBACK_MANIFEST || !process.env.BEANHOUSE_PRIVATE_DEPLOY_ADAPTER) {
    console.error('owner-held rollback manifest and deployment adapter are required; no device command was run');
    return EXIT.PRIVATE_INPUT_REQUIRED;
  }
  console.error('public orchestrator verified authorization but intentionally cannot execute the private deployment adapter');
  return EXIT.PRIVATE_INPUT_REQUIRED;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
