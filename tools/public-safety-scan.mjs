#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scanHistory = process.argv.includes('--git-history');
const scanIndex = process.argv.includes('--git-index') || scanHistory;
const ignoredDirs = new Set(['.git', 'node_modules', 'build', '.gradle', '.tv-build-stage', '.tv-artifacts', '.buildResult', '.local-release']);
const forbiddenExtensions = new Set(['.apk', '.aab', '.wgt', '.tpk', '.jks', '.keystore', '.p12', '.pfx', '.pkcs12', '.pem', '.key', '.cer', '.crt', '.der', '.p7b', '.p7c', '.mp4', '.mkv', '.mov', '.m4v', '.heic']);
const forbiddenNames = new Set(['author-signature.xml', 'signature1.xml', '.samsung-remote-token', 'local.properties']);
const findings = new Map();

function add(category) { findings.set(category, (findings.get(category) || 0) + 1); }
function forbiddenPath(relative, size) {
  const parts = relative.split('/');
  const base = path.basename(relative);
  const lower = relative.toLowerCase();
  if (forbiddenExtensions.has(path.extname(base).toLowerCase())) add('private_or_binary_artifact');
  if (forbiddenNames.has(base)) add('private_signing_or_runtime_file');
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) add('environment_file');
  if (parts.some(part => ['diagnostics', 'logs', 'prepared', 'backups', 'rollback', 'navigation-audits', 'tmp', 'visual'].includes(part.toLowerCase()))) add('runtime_evidence_or_generated_media');
  if (/\.(log|jsonl)$/i.test(base) && !lower.includes('/test/') && !lower.includes('/tests/')) add('log_or_diagnostic_output');
  if (size > 5 * 1024 * 1024) add('oversized_file');
}

const patterns = [
  ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ['provider_credential', /\b(?:gho_|ghp_|github_pat_|AKIA|AIza|sk-)[A-Za-z0-9_\-]{16,}/g],
  ['embedded_secret_assignment', /\b(?:token|secret|password|api[_-]?key)\s*[:=]\s*["'][A-Za-z0-9_\-]{24,}["']/gi],
  ['unquoted_secret_assignment', /^(?:export\s+)?[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*=\s*(?!replace-|example|placeholder|test-)[A-Za-z0-9._~+\/-]{16,}\s*$/gm],
  ['authorization_credential', /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+\/-]{20,}={0,2}\b/g],
  ['url_credentials', /https?:\/\/[^\s/@:]+:[^\s/@]+@/gi],
  ['personal_absolute_path', /\/(?:home|media)\/(?!user\b|example\b|runner\b|path\b)[A-Za-z0-9._-]+\//g],
  ['tailnet_hostname', /\b[A-Za-z0-9-]+\.[A-Za-z0-9-]+\.ts\.net\b/gi],
  ['private_lan_address', /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b/g],
  ['cgnat_address', /\b100\.(?:6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2}\b/g],
  ['hardware_address', /\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b/gi],
  ['physical_device_model', /\b(?:SM-[A-Z0-9]+|QN\d{2}[A-Z0-9]+)\b/g],
  ['personal_identity', new RegExp(`\\b${['Is', 'rael'].join('')}(?:'s)?\\b`, 'gi')]
];

function scanContent(buffer) {
  if (buffer.includes(0)) return;
  const text = buffer.toString('utf8');
  for (const [category, regex] of patterns) {
    regex.lastIndex = 0;
    while (regex.exec(text)) add(category);
  }
}

function walk(directory, prefix = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirs.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name), relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(absolute, relative);
    else if (entry.isFile()) { const stat = fs.statSync(absolute); forbiddenPath(relative, stat.size); scanContent(Buffer.from(relative)); scanContent(fs.readFileSync(absolute)); }
    else add('non_regular_file');
  }
}

function scanGitHistory() {
  const commits = execFileSync('git', ['rev-list', '--all'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  for (const commit of commits) {
    scanContent(execFileSync('git', ['cat-file', 'commit', commit], { cwd: root, maxBuffer: 4 * 1024 * 1024 }));
    const files = execFileSync('git', ['ls-tree', '-r', '--long', '--full-tree', commit], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    for (const row of files) {
      const match = row.match(/^\d+ blob ([a-f0-9]+)\s+(\d+)\t(.+)$/);
      if (!match) { add('unexpected_git_object'); continue; }
      const [, object, size, relative] = match;
      forbiddenPath(relative, Number(size));
      scanContent(Buffer.from(relative));
      scanContent(execFileSync('git', ['cat-file', 'blob', object], { cwd: root, maxBuffer: 32 * 1024 * 1024 }));
    }
  }
  const tags = execFileSync('git', ['for-each-ref', '--format=%(objectname) %(objecttype) %(*objecttype)', 'refs/tags'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  for (const row of tags) {
    const [object, type, peeledType = ''] = row.split(' ');
    if ((type === 'tag' && peeledType !== 'commit') || (type !== 'tag' && type !== 'commit')) add('invalid_tag_target');
    if (type === 'tag') scanContent(execFileSync('git', ['cat-file', 'tag', object], { cwd: root, maxBuffer: 4 * 1024 * 1024 }));
  }
}

function scanGitIndex() {
  let rows = '';
  try { rows = execFileSync('git', ['ls-files', '-s', '-z'], { cwd: root }); } catch { add('git_index_unavailable'); return; }
  for (const row of rows.toString('utf8').split('\0').filter(Boolean)) {
    const match = row.match(/^(\d+) ([a-f0-9]+) \d+\t(.+)$/);
    if (!match) { add('unexpected_git_index_entry'); continue; }
    const [, mode, object, relative] = match;
    if (mode !== '100644' && mode !== '100755') { add('non_regular_git_index_entry'); continue; }
    const buffer = execFileSync('git', ['cat-file', 'blob', object], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
    forbiddenPath(relative, buffer.length);
    scanContent(Buffer.from(relative));
    scanContent(buffer);
  }
}

walk(root);
if (scanIndex) scanGitIndex();
if (scanHistory) scanGitHistory();
const result = { mode: scanHistory ? 'working-tree-index-and-reachable-git-history' : scanIndex ? 'working-tree-and-index' : 'working-tree', categories: Object.fromEntries([...findings.entries()].sort()), total: [...findings.values()].reduce((a, b) => a + b, 0) };
console.log(JSON.stringify(result, null, 2));
if (result.total) process.exitCode = 1;
