'use strict';

const assert = require('assert');
const fs = require('fs');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

assert(source.includes("transferDestination=localStorage.getItem('beanhouse:transfer-destination')||'videos'"));
assert(source.includes('data-storage-destination'));
assert(source.includes("safeStoreText('beanhouse:transfer-destination',root)"));
assert(source.includes('function matchStorageUnit(root,units)'));
assert(!source.includes('external.slice().sort'), 'ambiguous multi-drive capacity must fail closed, not use another drive');
assert(source.includes("plan.destinationKind=usb?'usb':'internal'"));
assert(source.includes('plan.destinationAvailable=mounted'));
assert(source.includes('reservedTransferBytes(plan.destinationRoot)'));
assert(source.includes('destinationKind:plan.destinationKind'));
assert(source.includes('lockedDestination:true'));
assert(source.includes("meta&&meta.lockedDestination?String(meta.destination||'videos')"));
assert(source.includes('new tizen.DownloadRequest(admission.url,admission.destinationRoot,name'));
assert(source.includes("directPartialPath(id,destinationRoot)"));
assert(source.includes('destinationRoot:destinationRoot,resumable:true'));
assert(source.includes('sourceForPath(path,current.destinationRoot)'));
assert(source.includes("path==='videos/'+current.name"));
assert(source.includes("missingUsb?'<p class=\"notice warning\">USB disconnected"));

console.log('BeanHouseTV selectable USB delivery destination contracts passed');
