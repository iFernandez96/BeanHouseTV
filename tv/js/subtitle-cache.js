(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseSubtitleCache=api;
})(this,function(){
  'use strict';

  var ALLOWED={srt:true,vtt:true,smi:true,sami:true,ass:true,ssa:true};

  function extensionFor(track){
    var value=String(track&&track.name||track&&track.url||track&&track.playbackPath||'').split(/[?#]/)[0],match=/\.([a-z0-9]+)$/i.exec(value);
    return match&&ALLOWED[match[1].toLowerCase()]?match[1].toLowerCase():'';
  }

  function stableKey(url){
    var value=String(url||''),a=2166136261,b=2246822519;
    for(var index=0;index<value.length;index++){
      a^=value.charCodeAt(index);a=Math.imul(a,16777619)>>>0;
      b^=value.charCodeAt(value.length-index-1);b=Math.imul(b,3266489917)>>>0;
    }
    return('00000000'+a.toString(16)).slice(-8)+('00000000'+b.toString(16)).slice(-8);
  }

  function validContentType(value){
    if(!value)return true;
    value=String(value).toLowerCase();
    return /text\/|subtitle|subrip|vtt|ssa|ass|sami|octet-stream/.test(value)&&!/html|json|javascript|image|video/.test(value);
  }

  function validSrtSample(value,complete){
    var text=String(value||'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim(),blocks=text.split(/\n{2,}/),cues=0,previousIndex=-1,previousStart=-1;
    function milliseconds(match,offset){return(((Number(match[offset])*60+Number(match[offset+1]))*60+Number(match[offset+2]))*1000)+Number(match[offset+3]);}
    for(var position=0;position<blocks.length;position++){
      var lines=blocks[position].split('\n'),index,timing,start,end;
      if(lines.length<3||!/^\d+$/.test(lines[0].trim())){if(complete===false&&position===blocks.length-1&&cues)return true;return false;}
      index=Number(lines[0].trim());if(!isFinite(index)||index<=previousIndex)return false;
      timing=/^(\d{2,3}):([0-5]\d):([0-5]\d),(\d{3})\s+-->\s+(\d{2,3}):([0-5]\d):([0-5]\d),(\d{3})(?:\s+.*)?$/.exec(lines[1].trim());
      if(!timing){if(complete===false&&position===blocks.length-1&&cues)return true;return false;}
      start=milliseconds(timing,1);end=milliseconds(timing,5);if(end<=start||start<previousStart||!lines.slice(2).some(function(line){return!!line.trim();}))return false;
      previousIndex=index;previousStart=start;cues++;
    }
    return cues>0;
  }

  function validateInspection(extension,inspection,maxFileBytes){
    inspection=inspection||{};
    var size=Number(inspection.size)||0,sample=String(inspection.sample||'').replace(/^\uFEFF/,'');
    if(!extension||!ALLOWED[extension])throw new Error('Unsupported subtitle extension.');
    if(size<=0)throw new Error('The subtitle response was empty.');
    if(size>maxFileBytes)throw new Error('The subtitle file is too large.');
    if(sample.indexOf('\u0000')>=0)throw new Error('The subtitle response was binary.');
    if(/^\s*(?:<!doctype\s+html|<html\b)/i.test(sample))throw new Error('The subtitle URL returned a web page.');
    var cue=/\d\d?:\d\d(?::\d\d)?[.,]\d+\s+-->\s*\d\d?:\d\d(?::\d\d)?[.,]\d+/,
      valid=extension==='vtt'?/^\s*WEBVTT\b/i.test(sample)&&cue.test(sample):
      extension==='srt'?validSrtSample(sample,inspection.complete!==false):
      extension==='ass'||extension==='ssa'?/^Dialogue\s*:/im.test(sample):
      /<SYNC\b/i.test(sample);
    if(!valid)throw new Error('The response did not contain valid '+extension.toUpperCase()+' subtitle cues.');
    return{size:size,sample:sample};
  }

  function create(options){
    options=options||{};
    var adapter=options.adapter,store=options.store,key=options.storageKey||'beanhouse:subtitle-cache-v1',now=options.now||Date.now,maxFileBytes=Number(options.maxFileBytes)||5*1024*1024,maxBytes=Number(options.maxBytes)||32*1024*1024,maxCount=Number(options.maxCount)||32,ttlMs=Number(options.ttlMs)||30*24*60*60*1000,cacheRoot=options.cacheRoot||'wgt-private/beanhouse-subtitles',pending={},activePath='',metadata={version:1,entries:{}};
    if(!adapter||!adapter.download||!adapter.inspect||!adapter.remove||!adapter.localUri)throw new Error('Subtitle cache adapter is incomplete.');
    try{var loaded=JSON.parse(store&&store.getItem(key)||'null');if(loaded&&loaded.version===1&&loaded.entries&&typeof loaded.entries==='object')metadata=loaded;}catch(ignore){}

    function persist(){try{if(store)store.setItem(key,JSON.stringify(metadata));return true;}catch(ignore){return false;}}
    function entries(){return Object.keys(metadata.entries).map(function(id){return metadata.entries[id];});}
    function removeEntry(entry){return Promise.resolve(adapter.remove(entry.path)).then(function(){delete metadata.entries[entry.id];persist();return true;}).catch(function(){return false;});}
    function prune(){
      var time=now(),protectedPath=activePath,list=entries(),chain=Promise.resolve(),failed=0;
      list.filter(function(entry){return entry.path!==protectedPath&&Number(entry.expiresAt||0)<=time;}).forEach(function(entry){chain=chain.then(function(){return removeEntry(entry);}).then(function(success){if(!success)failed++;});});
      return chain.then(function(){
        var candidates=entries().filter(function(entry){return entry.path!==protectedPath;}).sort(function(a,b){return Number(a.lastUsedAt||a.createdAt||0)-Number(b.lastUsedAt||b.createdAt||0);}),position=0;
        function settle(){var remaining=entries(),bytes=remaining.reduce(function(sum,entry){return sum+(Number(entry.size)||0);},0);return{count:remaining.length,bytes:bytes,failed:failed,overLimit:remaining.length>maxCount||bytes>maxBytes};}
        function trim(){var state=settle(),entry;if(!state.overLimit||position>=candidates.length)return state;entry=candidates[position++];if(!metadata.entries[entry.id])return trim();return removeEntry(entry).then(function(success){if(!success)failed++;return trim();});}
        return trim();
      });
    }

    function clear(){
      var removable=entries().filter(function(entry){return entry.path!==activePath;}),removed=0,removedBytes=0,failed=0,failedBytes=0,work=Promise.resolve();
      removable.forEach(function(entry){work=work.then(function(){return removeEntry(entry);}).then(function(success){if(success){removed++;removedBytes+=Number(entry.size)||0;}else{failed++;failedBytes+=Number(entry.size)||0;}});});
      return work.then(function(){var remaining=entries();return{removed:removed,removedBytes:removedBytes,failed:failed,failedBytes:failedBytes,remaining:remaining.length,remainingBytes:remaining.reduce(function(total,entry){return total+(Number(entry.size)||0);},0),activeProtected:remaining.some(function(entry){return entry.path===activePath;})};});
    }

    function validateTrack(track){var url=String(track&&track.url||track&&track.playbackPath||''),extension=extensionFor(track);if(!/^https?:\/\//i.test(url))throw new Error('Remote subtitles require an HTTP or HTTPS URL.');if(!extension)throw new Error('Supported subtitle formats are SRT, VTT, SMI, SAMI, ASS, and SSA.');return{url:url,extension:extension,id:stableKey(url)};}

    function prepare(track){
      var identity;
      try{identity=validateTrack(track);}catch(error){return Promise.reject(error);}
      if(pending[identity.id])return pending[identity.id];
      var task=Promise.resolve().then(function(){
        var hit=metadata.entries[identity.id];
        if(!hit||hit.url!==identity.url||Number(hit.expiresAt||0)<=now())return null;
        return Promise.resolve(adapter.inspect(hit.path,maxFileBytes)).then(function(inspection){validateInspection(hit.extension,inspection,maxFileBytes);hit.size=Number(inspection.size)||hit.size;hit.lastUsedAt=now();persist();return Promise.resolve(adapter.localUri(hit.path)).then(function(uri){return{uri:uri,path:hit.path,size:hit.size,cacheHit:true,id:hit.id};});}).catch(function(){return removeEntry(hit).then(function(){return null;});});
      }).then(function(hit){
        if(hit)return hit;
        var fileName='subtitle-'+identity.id+'.'+identity.extension;
        return Promise.resolve(adapter.download(identity.url,cacheRoot,fileName,maxFileBytes)).then(function(result){
          result=result||{};
          if(!validContentType(result.contentType))throw new Error('The subtitle URL returned an unsupported content type.');
          var path=String(result.path||cacheRoot+'/'+fileName);
          var normalized=adapter.normalize?Promise.resolve(adapter.normalize(path)).catch(function(){return false;}):Promise.resolve(false);
          return normalized.then(function(){return adapter.inspect(path,maxFileBytes);}).then(function(inspection){
            var valid=validateInspection(identity.extension,inspection,maxFileBytes),time=now(),entry={id:identity.id,url:identity.url,extension:identity.extension,path:path,size:valid.size,createdAt:time,lastUsedAt:time,expiresAt:time+ttlMs};
            metadata.entries[identity.id]=entry;persist();
            return prune().then(function(){var current=metadata.entries[identity.id];if(!current)throw new Error('The subtitle cache could not retain this file.');return Promise.resolve(adapter.localUri(path)).then(function(uri){return{uri:uri,path:path,size:entry.size,cacheHit:false,id:entry.id};});});
          }).catch(function(error){return Promise.resolve(adapter.remove(path)).catch(function(){}).then(function(){throw error;});});
        });
      });
      pending[identity.id]=task.then(function(result){delete pending[identity.id];return result;},function(error){delete pending[identity.id];throw error;});
      return pending[identity.id];
    }

    function setActive(path){activePath=String(path||'');}
    function snapshot(){return JSON.parse(JSON.stringify(metadata));}
    function recover(){return prune();}
    return{prepare:prepare,prune:prune,clear:clear,recover:recover,setActive:setActive,snapshot:snapshot,stableKey:stableKey,extensionFor:extensionFor};
  }

  return{create:create,stableKey:stableKey,extensionFor:extensionFor,validateInspection:validateInspection,validContentType:validContentType,validSrtSample:validSrtSample};
});
