'use strict';

const assert=require('assert');
const fs=require('fs');
const path=require('path');

const server=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const harness=fs.readFileSync(path.join(__dirname,'..','tools','tv-navigation-audit.js'),'utf8');

for(const command of ['reset-home','ambient-reset','ambient-next','ambient-pause','ambient-resume']){
  assert(server.includes(`'${command}'`),`${command} must be explicitly allowlisted`);
}
assert(harness.includes('function ambientSnapshotSettled(snapshot)'));
assert(harness.includes('snapshot.playing||snapshot.modalOpen'));
assert(harness.includes('ambient.director.state!==ambient.stageScene'));
assert(harness.includes("includes(ambient.stageScene)"));
assert(harness.includes('image.complete&&image.naturalWidth>0&&image.naturalHeight>0'));
assert(harness.includes('BEANHOUSE_AUDIT_COMMAND'));
assert(harness.includes("process.env.BEANHOUSE_TV_HOST||''"));
assert(harness.includes('BEANHOUSE_TV_HOST is required'));
assert(!/BEANHOUSE_TV_HOST\|\|['\"](?:\d{1,3}\.){3}\d{1,3}/.test(harness),'the public audit tool must not embed a device address');
assert(server.includes('BEANHOUSE_AUDIT_OWNER'));
assert(harness.includes('auditOwner:AUDIT_OWNER||undefined'));
assert(harness.includes('BEANHOUSE_AUDIT_REMOTE_READY_DELAY'));
assert(harness.includes('setTimeout(()=>process.exit(1),25)'));
assert(harness.includes('report.initial=before'));
assert(harness.includes('ambient=${snapshot.ambient.director.state}/${snapshot.ambient.stageScene}'));
assert(harness.includes("if(command&&/^ambient-/.test(command))"));

console.log('BeanHouseTV navigation and ambient audit contract tests passed');
