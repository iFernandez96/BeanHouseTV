'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const assets={
  'coco-sleeping':{width:480,height:220,frames:4,duration:1600},
  'coco-zzz':{width:120,height:110,frames:8,duration:1600},
  'panther-sleeping':{width:480,height:220,frames:5,duration:2500},
  'panther-zzz':{width:120,height:110,frames:10,duration:2400},
  'mushu-sleeping':{width:480,height:220,frames:5,duration:2400},
  'mushu-zzz':{width:120,height:110,frames:10,duration:2400},
  'cats-wake':{width:480,height:220,frames:22,duration:11460},
  'cats-red-dot':{width:480,height:220,frames:39,duration:15380,maxBytes:1300000},
  'cats-playfight':{width:480,height:220,frames:39,duration:12380,maxBytes:1300000},
  'cats-settle':{width:480,height:220,frames:15,duration:13680},
  'coco-recent-climb':{width:480,height:220,frames:42,duration:9300},
  'panther-library-patrol':{width:360,height:150,frames:14,duration:12000},
  'mushu-transfer-parcel':{width:270,height:190,frames:11,duration:12000}
};

function run(command,args){return execFileSync(command,args,{encoding:'utf8'}).trim();}

for(const [name,expected] of Object.entries(assets)){
  test(`${name} has bounded TV-safe metadata and transparent boundaries`,()=>{
    const gif=path.join(root,'assets',`${name}.gif`),png=path.join(root,'assets',`${name}.png`);
    assert(fs.existsSync(gif));
    assert(fs.existsSync(png));
    assert(fs.statSync(gif).size<(expected.maxBytes||700000),`${name} must remain below the decode/package budget`);
    const dimensions=run('identify',['-format','%W %H',`${gif}[0]`]).split(/\s+/).map(Number);
    assert.deepEqual(dimensions,[expected.width,expected.height]);
    const frames=run('identify',[gif]).split('\n').length;
    assert.equal(frames,expected.frames);
    const duration=run('identify',['-format','%T\n',gif]).split('\n').reduce((sum,value)=>sum+Number(value),0)*10;
    assert.equal(duration,expected.duration);
    const x=expected.width-1,y=expected.height-1;
    const corners=run('convert',[gif,'-coalesce','-format',`%[fx:p{0,0}.a] %[fx:p{${x},0}.a] %[fx:p{0,${y}}.a] %[fx:p{${x},${y}}.a]\n`,'info:']);
    for(const value of corners.split(/\s+/))assert.equal(Number(value),0,`${name} corner alpha must stay transparent`);
  });
}

test('all decoded composites, loops, disposal and lifecycle handoffs pass the authoritative audit',()=>{
  const output=path.join(os.tmpdir(),`beanhouse-ambient-test-${process.pid}`);
  fs.rmSync(output,{recursive:true,force:true});
  run('python3',[path.join(root,'tools','audit-ambient-gifs.py'),'--assets',path.join(root,'assets'),'--output',output,'--verify']);
  const report=JSON.parse(fs.readFileSync(path.join(output,'report.json'),'utf8'));
  assert.deepEqual(report.verification_failures,[]);
  fs.rmSync(output,{recursive:true,force:true});
});
