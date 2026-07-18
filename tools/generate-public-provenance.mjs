#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselineRoot = process.argv[2] && path.resolve(process.argv[2]);
if (!baselineRoot || !fs.statSync(baselineRoot, { throwIfNoEntry: false })?.isDirectory()) {
  console.error('Usage: generate-public-provenance.mjs BASELINE_ROOT');
  process.exit(2);
}

const generated = new Set(['.git', 'node_modules', 'build', '.gradle', '.tv-build-stage', '.tv-artifacts', '.buildResult', '.local-release', 'diagnostics', 'logs', 'prepared', 'tmp', 'visual']);
function filesUnder(base, prefix = '', ignoreGenerated = false) {
  const result = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (entry.isDirectory() && ((entry.name === '.git') || (ignoreGenerated && generated.has(entry.name)))) continue;
    const absolute = path.join(base, entry.name);
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) result.push(...filesUnder(absolute, relative, ignoreGenerated));
    else if (entry.isFile()) result.push(relative);
    else throw new Error(`non-regular input: ${relative}`);
  }
  return result.sort();
}
function sha(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

const canonical = {
  android: { commit: '39a3476cac5527d667a018f5538ba2213c79140e', archiveSha256: 'f8552571cc1d9cd1e122a2d5f93774a3de09261ef24af2a8ce5dfa374b1b9d5b' },
  sender: { commit: 'b831a9cbaaa454f0a901361fd65a61c1cddf7c6f', archiveSha256: '6199849c6d3aefed20b644e100efd8ac230e71105d01e5fb45f762ae299c13e7' },
  tv: { commit: '80657e587cf5287128c2595b432478ad0d812f9e', archiveSha256: 'b4eb460e8378d225d9e8d6c463823c71082e0a0e2a8789044f59b2b867e2dbcd' }
};
const components = {};
for (const name of Object.keys(canonical)) {
  const sourceBase = path.join(baselineRoot, name), publicBase = path.join(root, name);
  const sourceFiles = filesUnder(sourceBase), publicFiles = filesUnder(publicBase, '', true), sourceSet = new Set(sourceFiles), publicSet = new Set(publicFiles);
  const entries = publicFiles.map(relative => {
    const publicSha256 = sha(path.join(publicBase, relative));
    if (!sourceSet.has(relative)) return { path: `${name}/${relative}`, provenance: 'public-sanitization-added', publicSha256 };
    const canonicalSha256 = sha(path.join(sourceBase, relative));
    return { path: `${name}/${relative}`, provenance: canonicalSha256 === publicSha256 ? 'canonical-unchanged' : 'canonical-sanitized', canonicalSha256, publicSha256 };
  });
  const counts = entries.reduce((value, entry) => { value[entry.provenance] = (value[entry.provenance] || 0) + 1; return value; }, {});
  components[name] = { ...canonical[name], counts: { ...counts, canonicalExcluded: sourceFiles.filter(file => !publicSet.has(file)).length }, files: entries };
}
const output = {
  schemaVersion: 1,
  scope: 'component files only; root packaging files are explicitly new public-release material',
  generatedFrom: 'exact git-archive extractions recorded in docs/LINEAGE.md',
  components
};
const destination = path.join(root, 'release', 'public-provenance.json');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, `${JSON.stringify(output, null, 2)}\n`, { mode: 0o644 });
console.log(JSON.stringify(Object.fromEntries(Object.entries(components).map(([name, value]) => [name, value.counts])), null, 2));
