const assert = require('assert');
const fs = require('fs');

const config = fs.readFileSync(require.resolve('../config.xml'), 'utf8');
const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

assert(config.includes('version="0.7.0"'), 'widget version must be 0.7.0');
assert(config.includes('required_version="5.0"'), 'resumable FileHandle seek requires Tizen Filesystem API 5.0');
assert(app.includes("app_version:'0.7.0'"), 'diagnostic version must match widget version');
assert(app.includes("version:'0.7.0'"), 'startup version must match widget version');
assert(app.includes('<span>0.7.0</span>'), 'About version must match widget version');

console.log('BeanHouseTV version/API consistency tests passed');
