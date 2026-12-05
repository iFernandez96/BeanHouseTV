(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.BeanHouseMediaParity=factory();
})(this,function(){
  'use strict';

  var SHA256_K=[
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];

  function asBytes(value){
    if(value instanceof Uint8Array)return value;
    if(value instanceof ArrayBuffer)return new Uint8Array(value);
    if(value&&value.buffer instanceof ArrayBuffer)return new Uint8Array(value.buffer,value.byteOffset||0,value.byteLength);
    throw new TypeError('SHA-256 input must be binary data');
  }
  function rotr(value,bits){return(value>>>bits)|(value<<(32-bits));}
  function hex32(value){return('00000000'+(value>>>0).toString(16)).slice(-8);}

  function Sha256(){
    this.state=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    this.buffer=new Uint8Array(64);this.bufferLength=0;this.totalBytes=0;this.finished=false;this.words=new Uint32Array(64);
  }
  Sha256.prototype._block=function(chunk,offset){
    var words=this.words,index;
    for(index=0;index<16;index++){var at=offset+index*4;words[index]=((chunk[at]<<24)|(chunk[at+1]<<16)|(chunk[at+2]<<8)|chunk[at+3])>>>0;}
    for(index=16;index<64;index++){var a=words[index-15],b=words[index-2],s0=rotr(a,7)^rotr(a,18)^(a>>>3),s1=rotr(b,17)^rotr(b,19)^(b>>>10);words[index]=(words[index-16]+s0+words[index-7]+s1)>>>0;}
    var h=this.state,A=h[0],B=h[1],C=h[2],D=h[3],E=h[4],F=h[5],G=h[6],H=h[7];
    for(index=0;index<64;index++){var big1=rotr(E,6)^rotr(E,11)^rotr(E,25),choose=(E&F)^(~E&G),t1=(H+big1+choose+SHA256_K[index]+words[index])>>>0,big0=rotr(A,2)^rotr(A,13)^rotr(A,22),majority=(A&B)^(A&C)^(B&C),t2=(big0+majority)>>>0;H=G;G=F;F=E;E=(D+t1)>>>0;D=C;C=B;B=A;A=(t1+t2)>>>0;}
    h[0]=(h[0]+A)>>>0;h[1]=(h[1]+B)>>>0;h[2]=(h[2]+C)>>>0;h[3]=(h[3]+D)>>>0;h[4]=(h[4]+E)>>>0;h[5]=(h[5]+F)>>>0;h[6]=(h[6]+G)>>>0;h[7]=(h[7]+H)>>>0;
  };
  Sha256.prototype.update=function(value){
    if(this.finished)throw new Error('SHA-256 digest already finalized');
    var bytes=asBytes(value),offset=0;this.totalBytes+=bytes.length;
    while(offset<bytes.length){var take=Math.min(64-this.bufferLength,bytes.length-offset);this.buffer.set(bytes.subarray(offset,offset+take),this.bufferLength);this.bufferLength+=take;offset+=take;if(this.bufferLength===64){this._block(this.buffer,0);this.bufferLength=0;}}
    return this;
  };
  Sha256.prototype.digestHex=function(){
    if(this.finished)throw new Error('SHA-256 digest already finalized');
    var bitLength=this.totalBytes*8,high=Math.floor(bitLength/0x100000000),low=bitLength>>>0,index;this.buffer[this.bufferLength++]=0x80;
    if(this.bufferLength>56){while(this.bufferLength<64)this.buffer[this.bufferLength++]=0;this._block(this.buffer,0);this.bufferLength=0;}
    while(this.bufferLength<56)this.buffer[this.bufferLength++]=0;
    for(index=3;index>=0;index--)this.buffer[this.bufferLength++]=(high>>>(index*8))&255;
    for(index=3;index>=0;index--)this.buffer[this.bufferLength++]=(low>>>(index*8))&255;
    this._block(this.buffer,0);this.finished=true;return this.state.map(hex32).join('');
  };

  function normalizeSha256(value){value=String(value||'').trim().toLowerCase();return/^[0-9a-f]{64}$/.test(value)?value:'';}
  function transferPlan(meta){
    meta=meta||{};var requested=String(meta.destination||meta.destinationRoot||'videos').trim()||'videos',digest=normalizeSha256(meta.sha256);
    return{destinationRoot:'videos',destinationKind:'internal',requestedDestination:requested,destinationFallback:requested!=='videos',expectedSha256:digest,verification:digest?'sha256':'size'};
  }
  function baseName(value){var name=String(value||'').split('/').pop(),dot=name.lastIndexOf('.');return(dot>0?name.slice(0,dot):name).toLowerCase();}
  function subtitleExtension(value){var match=/\.([^.]+)$/.exec(String(value||'').toLowerCase());return match&&/^(srt|vtt|smi|sami|ass|ssa)$/.test(match[1])?match[1]:'';}
  function subtitleLabel(videoName,subtitleName){
    var video=baseName(videoName),name=String(subtitleName||''),stem=baseName(name),extension=subtitleExtension(name);if(!extension||stem!==video&&stem.indexOf(video+'.')!==0)return null;
    var suffix=stem===video?'':stem.slice(video.length+1),parts=suffix?suffix.split('.'):[],forced=parts.indexOf('forced')>=0,cc=parts.indexOf('cc')>=0||parts.indexOf('sdh')>=0,language='';
    parts.some(function(part){if(/^[a-z]{2,3}(?:-[a-z]{2})?$/.test(part)&&['forced','cc','sdh'].indexOf(part)<0){language=part;return true;}return false;});
    var label=language?language.toUpperCase():'External';if(forced)label+=' · Forced';if(cc)label+=' · CC';label+=' · '+extension.toUpperCase();
    return{name:name,label:label,language:language,forced:forced,cc:cc,exact:stem===video,extension:extension};
  }
  function validatedSrtLabel(videoName,subtitleName){
    var conventional=subtitleLabel(videoName,subtitleName),name=String(subtitleName||''),extension=subtitleExtension(name),stem,parts,forced,cc,language='',label;
    if(conventional)return conventional.extension==='srt'?conventional:null;
    if(extension!=='srt')return null;
    stem=baseName(name);parts=stem.split(/[._ ]+/).filter(Boolean);forced=parts.indexOf('forced')>=0;cc=parts.indexOf('cc')>=0||parts.indexOf('sdh')>=0;
    parts.some(function(part){if(/^[a-z]{2,3}(?:-[a-z]{2})?$/.test(part)&&['forced','cc','sdh'].indexOf(part)<0){language=part;return true;}return false;});
    label=language?language.toUpperCase():'Validated';if(forced)label+=' · Forced';if(cc)label+=' · CC';label+=' · SRT';
    return{name:name,label:label,language:language,forced:forced,cc:cc,exact:false,extension:'srt',validatedByContent:true};
  }
  function adjacentSubtitles(videoName,files){
    return(files||[]).map(function(file){var name=typeof file==='string'?file:file&&file.name,match=subtitleLabel(videoName,name);if(!match)return null;match.file=file;return match;}).filter(Boolean).sort(function(a,b){if(a.exact!==b.exact)return a.exact?-1:1;if(a.forced!==b.forced)return a.forced?1:-1;return a.name.localeCompare(b.name);});
  }

  // Seek clamp shared by every seek path (AVPlay M1): when the container has not
  // reported a duration yet (duration<=0), skip the upper clamp instead of
  // collapsing every target to 0 (which restarted the video on FF).
  function clampSeekTarget(targetMs,durationMs){
    var target=Number(targetMs);if(!isFinite(target))target=0;
    var duration=Number(durationMs);if(!isFinite(duration))duration=0;
    if(duration>0)target=Math.min(target,Math.max(0,duration-1000));
    return Math.max(0,target);
  }

  // Progress-stall decision (AVPlay H1): pure tracker fed by the 5 s checkpoint
  // timer. Stalled = native state PLAYING at >=1x, not scrubbing/buffering, and
  // the reported position has not advanced for thresholdMs.
  function createPlaybackProgressTracker(options){
    options=options||{};
    var thresholdMs=Number(options.thresholdMs)>0?Number(options.thresholdMs):15000;
    var lastPositionMs=-1,lastProgressAt=0,hasBaseline=false;
    function reset(){lastPositionMs=-1;lastProgressAt=0;hasBaseline=false;}
    return{
      reset:reset,
      observe:function(sample){
        sample=sample||{};
        var now=Number(sample.now)||0;
        if(sample.playing!==true||Number(sample.speed)<1||sample.scrubbing||sample.buffering){reset();return{stalled:false,stalledMs:0};}
        var position=Number(sample.positionMs);
        if(!isFinite(position)||position<0){reset();return{stalled:false,stalledMs:0};}
        if(!hasBaseline||position!==lastPositionMs){hasBaseline=true;lastPositionMs=position;lastProgressAt=now;return{stalled:false,stalledMs:0};}
        var stalledMs=Math.max(0,now-lastProgressAt);
        return{stalled:stalledMs>=thresholdMs,stalledMs:stalledMs};
      }
    };
  }

  // Back-key layer decision (cycle-7 #17): every Back press removes exactly one
  // visible layer. Strict precedence: player menu > uncommitted scrub preview >
  // control chrome > stop playback (navigate back). Back during a scrub cancels
  // the preview (never commits — an accidental Back must not be destructive).
  // STOP (413) intentionally bypasses this decision and always stops.
  function playerBackAction(state){
    state=state||{};
    if(state.menuOpen)return'menu-return';
    if(state.scrubbing)return'scrub-cancel';
    if(state.chromeVisible)return'dismiss-chrome';
    return'stop';
  }

  // Pointer-intent tracker (cycle-7 #15): hover may only steal focus after a
  // significant REAL pointer move (>= moveThresholdPx) within the last staleMs.
  // Kills phantom mouseovers when scroll/rerender moves elements under an idle
  // cursor, so the pointer never fights D-pad focus. First-ever move admits.
  function createPointerIntentTracker(options){
    options=options||{};
    var thresholdPx=Number(options.moveThresholdPx)>0?Number(options.moveThresholdPx):8;
    var staleMs=Number(options.staleMs)>0?Number(options.staleMs):300;
    var lastX=null,lastY=null,lastSignificantAt=0;
    return{
      observeMove:function(sample){
        sample=sample||{};
        var x=Number(sample.x),y=Number(sample.y),now=Number(sample.now)||0;
        if(!isFinite(x)||!isFinite(y))return false;
        if(lastX===null){lastX=x;lastY=y;lastSignificantAt=now;return true;}
        var dx=x-lastX,dy=y-lastY;
        if(Math.sqrt(dx*dx+dy*dy)>=thresholdPx){lastX=x;lastY=y;lastSignificantAt=now;return true;}
        return false;
      },
      hoverAllowed:function(now){
        return lastSignificantAt>0&&(Number(now)||0)-lastSignificantAt<=staleMs;
      }
    };
  }

  // Timeline click-to-seek math (cycle-7 #15): pointer click x -> clamped seek
  // target in ms. Ratio clamps to 0..1 (clicks slightly off-track snap to the
  // nearest end); unusable geometry or duration -> null (caller falls back).
  function timelineSeekTarget(clientX,trackLeft,trackWidth,durationMs){
    var x=Number(clientX),left=Number(trackLeft),width=Number(trackWidth),duration=Number(durationMs);
    if(!isFinite(x)||!isFinite(left)||!(width>0)||!(duration>0))return null;
    var ratio=(x-left)/width;
    if(ratio<0)ratio=0;
    if(ratio>1)ratio=1;
    return clampSeekTarget(ratio*duration,duration);
  }

  // C1: pure decision for the playback-failure dialog's recovery actions. The
  // base dialog is Back + Retry (focus Retry), but Retry just re-hits the same
  // wall. When the failed item is a remote source we can offer a fresh prepare;
  // a video that was ALREADY prepared and still failed re-prepares from scratch
  // ('again', retry=true) instead of dead-ending.
  //
  // Default focus follows the failure type (classifyPlaybackFailure's reason),
  // because one OK press on "Prepare" starts a conversion that takes minutes:
  //   - 'codec': the TV cannot decode the file. Retry would hit the same wall,
  //     so focus Prepare ("Prepare again" when the prepared copy itself will
  //     not decode and has to be converted again).
  //   - 'prepare' (the player rejected the file while opening it): focus
  //     Prepare only when it was never prepared; a copy already made for this
  //     TV that fails to open points at the link, not the format.
  //   - dropped connection / stall / timeout / missing source / unknown:
  //     transient, so focus Retry. Prepare stays available but is not default.
  function playbackRecoveryPlan(failedItem,reason){
    var item=failedItem||{};
    var remote=!!item.remoteUrl;
    var canPrepare=remote&&!!item.sourceId&&!!item.sourcePath;
    var alreadyPrepared=!!item.preparationKey;
    var kind=String(reason||'');
    var needsConversion=kind==='codec'||(kind==='prepare'&&!alreadyPrepared);
    return{
      remote:remote,
      prepare:canPrepare?(alreadyPrepared?'again':'first'):null,
      prepareLabel:canPrepare?(alreadyPrepared?'Prepare again':'Prepare for TV'):null,
      prepareRetry:canPrepare&&alreadyPrepared,
      focus:canPrepare&&needsConversion?'prepare':'retry'
    };
  }

  return{Sha256:Sha256,normalizeSha256:normalizeSha256,transferPlan:transferPlan,subtitleLabel:subtitleLabel,validatedSrtLabel:validatedSrtLabel,adjacentSubtitles:adjacentSubtitles,clampSeekTarget:clampSeekTarget,createPlaybackProgressTracker:createPlaybackProgressTracker,playerBackAction:playerBackAction,createPointerIntentTracker:createPointerIntentTracker,timelineSeekTarget:timelineSeekTarget,playbackRecoveryPlan:playbackRecoveryPlan};
});
