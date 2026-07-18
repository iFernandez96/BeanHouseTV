'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { PLAN, requestJobId, ffmpegArguments } = require('../image-video-prepare');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-image-video-'));
const photo = path.join(root, 'phone photo.jpg');
const generated = spawnSync('ffmpeg', ['-v','error','-f','lavfi','-i','color=c=magenta:s=320x240','-frames:v','1','-threads','1','-y',photo]);
assert.strictEqual(generated.status, 0, String(generated.stderr));

const args = ffmpegArguments('http://127.0.0.1/source/media?document=photo.jpg', path.join(root, 'out.mp4'));
assert.ok(!args.includes('-loop'), 'remote query URLs must not enter image2 sequence mode');
assert.ok(args[args.indexOf('-vf') + 1].startsWith('loop=loop=-1:size=1:start=0,'), 'the decoded still frame is repeated in the filter graph');
assert.ok(args.includes('libx265') && args.includes('main10') && args.includes('hvc1') && args.includes('yuv420p10le'));
assert.strictEqual(requestJobId('stable-phone-source-path',1234,2470000),requestJobId('stable-phone-source-path',1234,2470000),'the same stable source identity reuses cache despite fetch-URL rotation');
assert.notStrictEqual(requestJobId('stable-phone-source-path',0,2470000),requestJobId('stable-phone-source-path',0,2470001),'size invalidates stale cache when modified is absent');
assert.notStrictEqual(requestJobId('stable-phone-source-path',1234,2470000),requestJobId('stable-phone-source-path',1235,2470000),'modified time invalidates changed content');

let sourceRequests=0, slowSourceRequests=0;
const sourceServer = http.createServer((request, response) => {
  const body = fs.readFileSync(photo);
  if (request.url.startsWith('/source/media?document=photo.jpg')) {
    sourceRequests++;
    response.writeHead(200, {'Content-Type':'image/jpeg','Content-Length':body.length});response.end(body);return;
  }
  if (request.url.startsWith('/source/slow?document=photo.jpg')) {
    slowSourceRequests++;
    response.writeHead(200, {'Content-Type':'image/jpeg','Content-Length':body.length});
    const timer=setTimeout(()=>response.end(body),5000);if(timer.unref)timer.unref();
    response.once('close',()=>clearTimeout(timer));return;
  }
  response.writeHead(404).end();
});

function listen(server) { return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));}); }
function close(server) { return new Promise(resolve=>server.close(()=>resolve())); }
function delay(ms) { return new Promise(resolve=>setTimeout(resolve,ms)); }
function startSender(port,token) {
  const sender = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env:{...process.env,BEANHOUSE_HOST:'127.0.0.1',BEANHOUSE_PORT:String(port),BEANHOUSE_SOURCE_TOKEN:token,BEANHOUSE_MEDIA_ROOTS:root,BEANHOUSE_SOURCE_REGISTRY_FILE:path.join(root,'sources.json'),BEANHOUSE_PREPARE_DIR:path.join(root,'prepared'),BEANHOUSE_PREPARE_MIN_FREE_BYTES:'0',BEANHOUSE_IMAGE_VIDEO_MIN_FREE_BYTES:'0',BEANHOUSE_DIAGNOSTICS_DIR:path.join(root,'diagnostics')},
    stdio:['ignore','pipe','pipe']
  });
  let stderr='';sender.stderr.on('data',chunk=>{stderr+=String(chunk);});
  sender.ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(`sender start timed out: ${stderr}`)),5000);sender.stdout.on('data',chunk=>{if(String(chunk).includes('server_ready')){clearTimeout(timer);resolve();}});sender.once('exit',code=>reject(new Error(`sender exited ${code}: ${stderr}`)));});
  return sender;
}
function stopSender(sender) { if(!sender||sender.exitCode!==null)return Promise.resolve();sender.kill('SIGTERM');return new Promise(resolve=>sender.once('exit',resolve)); }
async function waitForJob(base,id,token,states=['ready','failed','canceled']) {
  let response,job;
  for(let index=0;index<160;index++){response=await fetch(`${base}/api/image-video/${id}?token=${token}`);job=await response.json();if(states.includes(job.state))return job;await delay(50);}
  throw new Error(`image-video job ${id} did not reach ${states.join('/')}: ${JSON.stringify(job)}`);
}

(async()=>{
  const sourcePort = await listen(sourceServer), senderPort = sourcePort + 1, token = 'image-video-test-token', base=`http://127.0.0.1:${senderPort}`;
  let sender=startSender(senderPort,token);
  try{
    await sender.ready;
    const body={imageKey:'photo-query-url-test',url:`http://127.0.0.1:${sourcePort}/source/media?document=photo.jpg`,name:'phone photo.jpg',size:fs.statSync(photo).size,modified:1234};
    let response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.strictEqual(response.status,202);
    let job=await response.json();
    job=await waitForJob(base,job.id,token);
    assert.strictEqual(job.state,'ready',JSON.stringify(job));
    assert.deepStrictEqual({mime:job.output.mime,codec:job.output.codec,profile:job.output.profile,bitDepth:job.output.bitDepth,width:job.output.width,height:job.output.height,durationSeconds:job.output.durationSeconds,frameRate:job.output.frameRate},{mime:'video/mp4',codec:'hevc',profile:'main10',bitDepth:10,width:3840,height:2160,durationSeconds:1,frameRate:24});
    const streamUrl=`${base}${job.output.url}`,outputSize=job.output.size;
    response=await fetch(streamUrl);
    assert.strictEqual(response.status,200);assert.strictEqual(Number(response.headers.get('content-length')),outputSize);assert.strictEqual((await response.arrayBuffer()).byteLength,outputSize);
    response=await fetch(streamUrl,{method:'HEAD'});
    assert.strictEqual(response.status,200);assert.strictEqual(Number(response.headers.get('content-length')),outputSize);assert.strictEqual((await response.arrayBuffer()).byteLength,0);
    response=await fetch(streamUrl,{headers:{Range:'bytes=0-63'}});
    assert.strictEqual(response.status,206);assert.strictEqual(response.headers.get('content-range').startsWith('bytes 0-63/'),true);assert.strictEqual((await response.arrayBuffer()).byteLength,64);
    response=await fetch(streamUrl,{headers:{Range:'bytes=-32'}});
    assert.strictEqual(response.status,206);assert.strictEqual(response.headers.get('content-range'),`bytes ${outputSize-32}-${outputSize-1}/${outputSize}`);assert.strictEqual((await response.arrayBuffer()).byteLength,32);
    response=await fetch(streamUrl,{headers:{Range:`bytes=${outputSize}-`}});
    assert.strictEqual(response.status,416);assert.strictEqual(response.headers.get('content-range'),`bytes */${outputSize}`);assert.strictEqual(response.headers.get('accept-ranges'),'bytes');
    response=await fetch(streamUrl,{method:'POST'});
    assert.strictEqual(response.status,405);assert.strictEqual(response.headers.get('allow'),'GET, HEAD');
    response=await fetch(`${base}/api/image-video/${job.id}?token=${token}`,{method:'HEAD'});
    assert.strictEqual(response.status,200);assert.ok(Number(response.headers.get('content-length'))>0);assert.strictEqual((await response.arrayBuffer()).byteLength,0);

    const rotated={...body,url:`http://127.0.0.1:${sourcePort}/source/media?document=photo.jpg&token=rotated`};
    response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(rotated)});
    assert.strictEqual(response.status,200,'a rotating source URL reuses the in-memory ready cache');
    assert.strictEqual((await response.json()).id,job.id);assert.strictEqual(sourceRequests,1,'cache reuse must not refetch the phone image');

    await stopSender(sender);sender=startSender(senderPort,token);await sender.ready;
    response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(rotated)});
    assert.strictEqual(response.status,200,'a validated persistent cache hit is ready immediately after restart');
    const restarted=await response.json();assert.strictEqual(restarted.id,job.id);assert.strictEqual(restarted.state,'ready');assert.strictEqual(sourceRequests,1,'persistent cache validation must not refetch the phone image');

    await stopSender(sender);
    const cachedOutput=path.join(root,'prepared','image-video',`${job.id}.mp4`),descriptor=fs.openSync(cachedOutput,'r+');
    try{fs.writeSync(descriptor,Buffer.from('broken!!'),0,8,0);}finally{fs.closeSync(descriptor);}
    sender=startSender(senderPort,token);await sender.ready;
    response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(rotated)});
    assert.strictEqual(response.status,202,'a corrupt persistent cache entry is rejected and rebuilt');
    let rebuilt=await response.json();rebuilt=await waitForJob(base,rebuilt.id,token);assert.strictEqual(rebuilt.state,'ready',JSON.stringify(rebuilt));assert.strictEqual(sourceRequests,2,'cache corruption triggers one source rebuild');

    const invalidated={...rotated,size:body.size+1};
    response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(invalidated)});
    assert.strictEqual(response.status,202);let changed=await response.json();assert.notStrictEqual(changed.id,job.id,'size changes invalidate the cache identity');
    changed=await waitForJob(base,changed.id,token);assert.strictEqual(changed.state,'ready',JSON.stringify(changed));assert.strictEqual(sourceRequests,3,'invalidated content is fetched and rebuilt');

    const slow={imageKey:'photo-cancel-test',url:`http://127.0.0.1:${sourcePort}/source/slow?document=photo.jpg`,name:'phone photo.jpg',size:body.size,modified:9999};
    response=await fetch(`${base}/api/image-video?token=${token}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(slow)});
    assert.strictEqual(response.status,202);let canceled=await response.json();
    canceled=await waitForJob(base,canceled.id,token,['transcoding','failed']);assert.strictEqual(canceled.state,'transcoding',JSON.stringify(canceled));
    for(let index=0;index<100&&slowSourceRequests===0;index++)await delay(10);
    assert.strictEqual(slowSourceRequests,1,'the cancellation test reaches the active source download');
    response=await fetch(`${base}/api/image-video/${canceled.id}?token=${token}`,{method:'DELETE'});assert.strictEqual(response.status,200);canceled=await response.json();assert.strictEqual(canceled.state,'canceled');
    canceled=await waitForJob(base,canceled.id,token);assert.strictEqual(canceled.state,'canceled');assert.strictEqual(slowSourceRequests,1);
    response=await fetch(`${base}/image-video/${canceled.id}?token=${token}`);assert.strictEqual(response.status,404,'canceled jobs cannot be streamed');

    const output=path.join(root,'prepared','image-video',`${job.id}.mp4`),probe=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,profile,width,height,pix_fmt,codec_tag_string,r_frame_rate','-show_entries','format=duration','-of','json',output],{encoding:'utf8'});
    assert.strictEqual(probe.status,0,probe.stderr);const media=JSON.parse(probe.stdout),stream=media.streams[0];
    assert.deepStrictEqual({codec:stream.codec_name,profile:stream.profile,tag:stream.codec_tag_string,width:stream.width,height:stream.height,pixelFormat:stream.pix_fmt,rate:stream.r_frame_rate,duration:Number(media.format.duration)},{codec:'hevc',profile:'Main 10',tag:'hvc1',width:PLAN.width,height:PLAN.height,pixelFormat:'yuv420p10le',rate:'24/1',duration:1});
    await delay(200);response=await fetch(`${base}/api/diagnostics`);assert.strictEqual(response.status,200);const diagnostics=await response.text();
    for(const event of ['image_video_source_staged','image_video_output_verified','image_video_ready','image_video_cache_hit','image_video_cache_invalid','image_video_stream_completed','image_video_cancel_requested','image_video_canceled'])assert.ok(diagnostics.includes(`"event":"${event}"`),`missing UHD telemetry event ${event}`);
    assert.ok(!diagnostics.includes(token),'diagnostics must not expose the source token');assert.ok(!diagnostics.includes('token=rotated'),'diagnostics must not expose rotating phone URL tokens');
    console.log('Image-video preparation checks passed (Main10, range matrix, cache reuse/restart/invalidation, cancellation)');
  } finally {
    await stopSender(sender);await close(sourceServer);fs.rmSync(root,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
