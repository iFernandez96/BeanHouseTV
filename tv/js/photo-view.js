(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHousePhotoView=api;
})(this,function(){
  'use strict';

  // Pure photo-viewer logic (IMAGE-VIEWING.md §3/§4): photo-show payload
  // normalization, the ordered session (list + index) the TV owns, the D-pad
  // key policy, the one-layer Back rule and the photo telemetry frame. Every
  // DOM/img.decode effect stays in the host app so this whole surface runs as
  // node host tests.

  var SESSION_LIMIT=500;   // §2: a session of 500 photos never grows TV memory

  function itemType(raw){
    if(raw&&raw.type==='video')return'video';
    if(raw&&raw.type==='image')return'image';
    var value=String(raw&&raw.name||raw&&raw.url||'').split(/[?#]/)[0];
    return /\.(mp4|mkv|mov|m4v|webm|ts|m2ts)$/i.test(value)?'video':'image';
  }

  function cleanItem(raw,allowVideo){
    if(!raw||typeof raw!=='object')return null;
    var url=typeof raw.url==='string'?raw.url.trim():'';
    if(!url)return null;
    var type=itemType(raw);
    if(type==='video'&&!allowVideo)return null;
    return{
      type:type,
      url:url,
      thumbnailUrl:typeof raw.thumbnailUrl==='string'&&raw.thumbnailUrl.trim()?raw.thumbnailUrl.trim():null,
      name:typeof raw.name==='string'?raw.name:'',
      takenAt:isFinite(Number(raw.takenAt))&&Number(raw.takenAt)>0?Number(raw.takenAt):null,
      media:raw.media&&typeof raw.media==='object'?raw.media:null
    };
  }

  function normalizeShow(args,allowVideo){
    if(!args||typeof args!=='object')return null;
    var rawItems=Array.isArray(args.items)?args.items:args.url?[args]:null;
    if(!rawItems||!rawItems.length)return null;
    var items=[];
    for(var index=0;index<rawItems.length&&items.length<SESSION_LIMIT;index++){
      var item=cleanItem(rawItems[index],allowVideo);
      if(item)items.push(item);
    }
    if(!items.length)return null;
    var startIndex=Math.round(Number(args.index));
    if(!isFinite(startIndex)||startIndex<0)startIndex=0;
    if(startIndex>=items.length)startIndex=items.length-1;
    return{items:items,index:startIndex,sessionId:typeof args.sessionId==='string'&&args.sessionId?String(args.sessionId).slice(0,128):null};
  }

  // photo-show args -> {items,index,sessionId} or null (bad-arg). Accepts a
  // full item list or a single {url,...} push; index clamps into range.
  function normalizePhotoShow(args){
    return normalizeShow(args,false);
  }

  // Sources may interleave images and videos. The viewer owns one ordered
  // session so crossing a media boundary never falls back to a separate queue.
  function normalizeMediaShow(args){return normalizeShow(args,true);}

  // The ordered session, authoritative on the TV (§4). No wraparound: hitting
  // an edge returns changed:false so the host can pulse the caption instead.
  function createPhotoSession(normalized){
    var items=normalized.items.slice(),index=normalized.index,sessionId=normalized.sessionId||('photo-'+Date.now());
    function clamp(value){return Math.max(0,Math.min(items.length-1,value));}
    return{
      sessionId:sessionId,
      count:function(){return items.length;},
      index:function(){return index;},
      current:function(){return items[index];},
      peek:function(offset){var at=index+(Number(offset)||0);return at>=0&&at<items.length?items[at]:null;},
      advance:function(delta){
        delta=Math.round(Number(delta));
        if(!isFinite(delta)||!delta)return{changed:false,index:index};
        var next=clamp(index+delta),changed=next!==index;
        index=next;
        return{changed:changed,index:index,item:items[index],atEdge:!changed};
      },
      goTo:function(target){
        target=Math.round(Number(target));
        if(!isFinite(target)||target<0||target>=items.length)return{changed:false,index:index,badIndex:true};
        var changed=target!==index;
        index=target;
        return{changed:changed,index:index,item:items[index]};
      }
    };
  }

  // photo-nav args -> a session mutation ({delta}|{index}); pure so the
  // command contract (applied / ignored bad-arg) is testable.
  function applyNav(session,args){
    if(!session)return{code:'no-session'};
    var hasDelta=args&&args.delta!==undefined,hasIndex=args&&args.index!==undefined;
    if(hasDelta){
      var delta=Math.round(Number(args.delta));
      if(!isFinite(delta)||!delta)return{code:'bad-arg'};
      return{ok:true,move:session.advance(delta)};
    }
    if(hasIndex)
      {var move=session.goTo(args.index);return move.badIndex?{code:'bad-arg'}:{ok:true,move:move};}
    return{code:'bad-arg'};
  }

  // One-layer Back rule (§3): chrome up -> hide chrome; bare image -> exit.
  function backAction(chromeVisible){return chromeVisible?'hide-chrome':'exit';}

  // D-pad policy: left/right navigate, back follows the one-layer rule, any
  // other confirm/vertical key toggles the caption chrome.
  function keyAction(keyCode,chromeVisible){
    keyCode=Number(keyCode);
    if(keyCode===37)return{action:'prev'};
    if(keyCode===39)return{action:'next'};
    if(keyCode===10009)return{action:backAction(chromeVisible)==='exit'?'exit':'hide-chrome'};
    if(keyCode===13||keyCode===29443)return{action:chromeVisible?'hide-chrome':'show-chrome'};
    if(keyCode===38||keyCode===40)return{action:'show-chrome'};
    return{action:'none'};
  }

  // Two-phase render plan (§2): the cached thumbnail lands instantly, the
  // full-res cross-fades in after img.decode(). No thumbnail -> single phase.
  function renderPlan(item){
    if(!item||item.type==='video')return null;
    return{preview:item.thumbnailUrl||null,full:item.url,twoPhase:!!item.thumbnailUrl};
  }

  // Capture the exact render target before asynchronous image load/decode work
  // begins. A generation check alone is not enough: a mixed session can be
  // replaced while an older Image callback is still queued by the browser.
  function createRenderGuard(session,generation){
    var item=session&&session.current&&session.current();
    if(!item)return null;
    return{
      generation:Number(generation)||0,
      sessionId:String(session.sessionId||''),
      index:Number(session.index()),
      url:String(item.url||'')
    };
  }

  function renderGuardCurrent(guard,session,generation){
    var item=session&&session.current&&session.current();
    return!!guard&&!!item&&guard.generation===(Number(generation)||0)&&
      guard.sessionId===String(session.sessionId||'')&&
      guard.index===Number(session.index())&&guard.url===String(item.url||'');
  }

  // The preview is intentionally retained on any load/decode failure. Only a
  // current, decoded full-resolution frame is allowed to start the crossfade.
  function handoffDecision(current,fullReady,hasPreview){
    if(!current)return'ignore';
    if(!fullReady)return hasPreview?'keep-preview':'keep-surface';
    return hasPreview?'crossfade':'show-full';
  }

  // A photo can opt into the UHD enhancement only when the source identity the
  // desktop service needs survived catalog normalization. imageKey is stable
  // across sessions; modified remains a separate cache-invalidation input.
  function stableImageKey(value){
    value=String(value||'');
    var left=2166136261,right=2166136261,index;
    for(index=0;index<value.length;index++){
      left^=value.charCodeAt(index);left=Math.imul?Math.imul(left,16777619):((left*16777619)>>>0);
      right^=value.charCodeAt(value.length-index-1);right=Math.imul?Math.imul(right,16777619):((right*16777619)>>>0);
    }
    return'image-'+(left>>>0).toString(36)+'-'+(right>>>0).toString(36);
  }

  function uhdRequest(item,phoneSource){
    var media=item&&item.media&&typeof item.media==='object'?item.media:null;
    if(!item||item.type==='video'||!media)return null;
    var source=String(media.sourceId||''),path=String(media.sourcePath||''),url=String(media.originalRemoteUrl||'');
    if(phoneSource&&!url)return null;
    // Phone URLs may carry rotating access tokens. Prefer the catalog identity
    // for the stable cache key while still sending the current reachable URL.
    var identity=source&&path?source+'|'+path:url;
    if(!identity)return null;
    var request={
      imageKey:stableImageKey(identity),
      name:String(media.name||item.name||''),
      size:Math.max(0,Number(media.size)||0),
      modified:Math.max(0,Number(media.modified)||0)
    };
    if(phoneSource||!source||!path)request.url=url;
    else{request.source=source;request.path=path;}
    return request;
  }

  // Strictly classify the image-video envelope before it can reach AVPlay.
  // A malformed or non-Main10 result falls back to the already-visible image.
  function uhdEnvelopeDecision(value){
    if(!value||Number(value.schemaVersion)!==1||typeof value.id!=='string'||!value.id)return'invalid';
    var state=String(value.state||'');
    if(state==='queued'||state==='transcoding')return'poll';
    if(state==='failed'||state==='canceled')return'failed';
    if(state!=='ready')return'invalid';
    var output=value.output;
    if(!output||typeof output.url!=='string'||!output.url||String(output.mime||'').toLowerCase()!=='video/mp4'||String(output.codec||'').toLowerCase()!=='hevc'||
      String(output.profile||'').toLowerCase()!=='main10'||Number(output.bitDepth)!==10||
      Number(output.width)!==3840||Number(output.height)!==2160||Number(output.frameRate)!==24||
      Number(output.durationSeconds)<0.95||Number(output.durationSeconds)>1.05)return'invalid';
    return'ready';
  }

  // Keep warm work across adjacent photo navigation, but tear it down when the
  // viewer really leaves the screen. Ready cache entries are immutable and do
  // not need a DELETE; queued/transcoding work does.
  function uhdReleaseDecision(reason,cancelRequested,jobId,jobState){
    reason=String(reason||'cleanup');
    var preserveWarm=reason==='photo_navigation'||reason==='superseded',cancel=!!cancelRequested;
    return{
      preserveWarm:preserveWarm,
      cancelWarmServer:cancel&&!preserveWarm,
      cancelCurrentServer:cancel&&!!jobId&&String(jobState||'')!=='ready'
    };
  }

  // Memory discipline (§2): after the current image is onscreen, decode ONLY
  // the next adjacent image's display URL. Videos and session edges never
  // allocate a prefetch slot.
  function prefetchPlan(session){
    var next=session?session.peek(1):null,index=session?session.index():-1;
    if(!next||next.type==='video'||!next.url)return null;
    return{sessionId:String(session.sessionId||''),fromIndex:index,index:index+1,url:String(next.url)};
  }

  function prefetchGuardCurrent(plan,session,generation,currentGeneration){
    var next=session&&session.peek&&session.peek(1);
    return!!plan&&!!next&&next.type!=='video'&&Number(generation)===Number(currentGeneration)&&
      plan.sessionId===String(session.sessionId||'')&&plan.fromIndex===Number(session.index())&&
      plan.index===Number(session.index())+1&&plan.url===String(next.url||'');
  }

  function prefetchMatchesCurrent(plan,session){
    var current=session&&session.current&&session.current();
    return!!plan&&!!current&&current.type!=='video'&&plan.sessionId===String(session.sessionId||'')&&
      plan.index===Number(session.index())&&plan.url===String(current.url||'');
  }

  // Telemetry frame data for the 'photo' channel (§4 mirror pattern).
  function telemetryData(session,active){
    if(!session||active===false)return{active:false};
    var item=session.current()||{};
    return{active:true,photoSessionId:session.sessionId,index:session.index(),total:session.count(),name:String(item.name||'')};
  }

  return{
    SESSION_LIMIT:SESSION_LIMIT,
    normalizePhotoShow:normalizePhotoShow,
    normalizeMediaShow:normalizeMediaShow,
    createPhotoSession:createPhotoSession,
    applyNav:applyNav,
    backAction:backAction,
    keyAction:keyAction,
    renderPlan:renderPlan,
    createRenderGuard:createRenderGuard,
    renderGuardCurrent:renderGuardCurrent,
    handoffDecision:handoffDecision,
    stableImageKey:stableImageKey,
    uhdRequest:uhdRequest,
    uhdEnvelopeDecision:uhdEnvelopeDecision,
    uhdReleaseDecision:uhdReleaseDecision,
    prefetchPlan:prefetchPlan,
    prefetchGuardCurrent:prefetchGuardCurrent,
    prefetchMatchesCurrent:prefetchMatchesCurrent,
    telemetryData:telemetryData
  };
});
