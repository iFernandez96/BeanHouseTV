(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseProductParity=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';

  function finite(value,fallback){value=Number(value);return isFinite(value)&&value>=0?value:(fallback||0);}

  function normalizeRemoteRecent(item){
    if(!item||typeof item!=='object'||!item.mediaKey)return null;
    return{
      mediaKey:String(item.mediaKey),name:String(item.name||'Untitled video'),size:finite(item.size),
      sourceId:String(item.sourceId||'unknown'),sourcePath:String(item.sourcePath||''),url:String(item.url||''),thumbnail:String(item.thumbnail||''),
      position:finite(item.position),duration:finite(item.duration),lastPlayed:finite(item.lastPlayed),
      watched:!!item.watched,updatedAt:finite(item.updatedAt),externalSubtitles:Array.isArray(item.externalSubtitles)?item.externalSubtitles.slice(0,12):[]
    };
  }

  function normalizeRemoteRecents(items,limit){
    var seen={},clean=[];
    (Array.isArray(items)?items:[]).forEach(function(item){item=normalizeRemoteRecent(item);if(!item||seen[item.mediaKey])return;seen[item.mediaKey]=true;clean.push(item);});
    clean.sort(function(a,b){return(b.lastPlayed||b.updatedAt)-(a.lastPlayed||a.updatedAt);});
    return clean.slice(0,Math.max(1,Number(limit)||100));
  }

  function rememberRemoteRecent(items,item,changes,now,limit){
    var key=String(item&&item.queueMediaKey||item&&item.mediaKey||''),previous=null;
    normalizeRemoteRecents(items,Math.max(1,Number(limit)||100)).forEach(function(entry){if(entry.mediaKey===key)previous=entry;});
    var next={};Object.keys(previous||{}).forEach(function(name){next[name]=previous[name];});
    next.mediaKey=key;next.name=String(item&&item.name||next.name||'Untitled video');next.size=finite(item&&item.size,next.size);
    next.sourceId=String(item&&item.sourceId||next.sourceId||'unknown');next.sourcePath=String(item&&item.sourcePath||next.sourcePath||'');
    next.url=String(item&&item.remoteUrl||item&&item.url||next.url||'');next.thumbnail=String(item&&item.thumbnail||next.thumbnail||'');next.externalSubtitles=(item&&item.externalSubtitles||next.externalSubtitles||[]).slice(0,12);
    ['position','duration','lastPlayed','watched'].forEach(function(name){if(changes&&changes[name]!==undefined)next[name]=changes[name];else if(item&&item[name]!==undefined)next[name]=item[name];});
    next.updatedAt=finite(now,Date.now());
    return normalizeRemoteRecents([next].concat(items||[]),limit);
  }

  function summarizeSelection(items,selected){
    var chosen=(items||[]).filter(function(item){return selected&&selected[String(item.path)];});
    return{count:chosen.length,bytes:chosen.reduce(function(total,item){return total+finite(item.size);},0),items:chosen};
  }

  function networkAssessment(result,bitrateBitsPerSecond){
    var mbps=finite(result&&result.mbps),required=finite(bitrateBitsPerSecond)/1000000,headroom=required?mbps/required:0,label,detail;
    if(required){
      if(headroom>=2.5){label='Excellent';detail='Enough measured headroom for this title.';}
      else if(headroom>=1.5){label='Good';detail='Likely enough headroom, though Wi-Fi variation may still buffer.';}
      else if(headroom>=1){label='Marginal';detail='Measured speed is close to the title bitrate; prepare a smaller TV copy if buffering continues.';}
      else{label='Too slow';detail='Measured speed is below the title bitrate; prepare a TV-friendly copy or improve the local link.';}
    }else if(mbps>=80){label='Excellent';detail='Strong local throughput for most direct-play video.';}
    else if(mbps>=30){label='Good';detail='Suitable for many HD titles; very high bitrate video may still buffer.';}
    else if(mbps>=12){label='Limited';detail='Suitable for moderate bitrate video; prepare large titles if playback is choppy.';}
    else{label='Poor';detail='Local throughput is low for video. Check Wi-Fi signal or use a wired connection.';}
    return{label:label,detail:detail,requiredMbps:required,headroom:headroom};
  }

  // Header status pill: what the viewer is told about the link to House
  // Courier, and the dot colour that goes with it. The pill must never claim
  // progress it is not making: with no connection details saved there is
  // nothing to connect to ("Not set up"), and "Connecting…" is a waiting state
  // (amber), not a healthy one (green is reserved for "Online").
  function receiverPillState(rawStatus,configured){
    var raw=String(rawStatus||'');
    if(!configured)return{display:'Not set up',tone:'setup'};
    if(/offline/i.test(raw))return{display:'Offline',tone:'offline'};
    if(/ready|found|connected/i.test(raw))return{display:'Online',tone:'online'};
    return{display:'Connecting…',tone:'waiting'};
  }
  // Viewer-facing reason a source list could not be loaded. Browser fetch
  // exceptions ("Failed to fetch", timeouts) are developer text and stay in the
  // log; the screen gets one plain sentence.
  function sourceFailureMessage(error,fallback){
    var name=String(error&&error.name||''),message=String(error&&error.message||'');
    if(!message)return fallback||'Could not load sources';
    if(name==='TypeError'||name==='AbortError'||name==='RequestTimeoutError'||/failed to fetch|load failed|networkerror|timed out/i.test(message))return'Can’t reach House Courier';
    return message;
  }

  return{receiverPillState:receiverPillState,sourceFailureMessage:sourceFailureMessage,normalizeRemoteRecent:normalizeRemoteRecent,normalizeRemoteRecents:normalizeRemoteRecents,rememberRemoteRecent:rememberRemoteRecent,summarizeSelection:summarizeSelection,networkAssessment:networkAssessment};
});
