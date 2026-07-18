(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHousePreparationRequest=api;
})(this,function(){
  'use strict';

  var MEDIA=/\.(?:mp4|m4v|mkv|mov|webm|ts|m2ts)$/i;

  function build(options){
    options=options||{};
    var source=options.source&&typeof options.source==='object'?options.source:null,sourceId=String(options.sourceId||''),path=String(options.path||''),url=String(options.inputUrl||''),name=String(options.name||''),size=Number(options.size),mobile=!!(source&&source.type==='phone'),useUrl=mobile||!source&&/^https?:\/\//i.test(url),body={preparationKey:String(options.preparationKey||''),intent:String(options.intent||'play'),client:String(options.client||'beanhouse-tv')};
    if(options.retry)body.retry=true;
    var audioPreset=String(options.audioPreset||'').toLowerCase();
    if(['dialogue','night','normalize'].indexOf(audioPreset)>=0)body.audioPreset=audioPreset;
    if(useUrl){
      if(source&&(source.online===false||source.available===false))return{ok:false,kind:'url',error:'The phone source is offline or no folder is shared. Reconnect it, then retry preparation.'};
      if(!/^https?:\/\/[^\s]+$/i.test(url))return{ok:false,kind:'url',error:'The phone did not provide a reachable video address. Refresh Sources, then retry.'};
      if(!MEDIA.test(name))return{ok:false,kind:'url',error:'This source did not provide a supported video filename for preparation.'};
      if(!Number.isSafeInteger(size)||size<=0)return{ok:false,kind:'url',error:'The phone did not report a valid file size. Refresh its catalog before preparing this video.'};
      body.inputUrl=url;body.name=name;body.size=size;body.modified=Number(options.modified)||0;
      if(/^[a-f0-9]{64}$/i.test(String(options.sha256||'')))body.sha256=String(options.sha256).toLowerCase();
      if(/^https?:\/\/[^\s]+$/i.test(String(options.hashUrl||'')))body.hashUrl=String(options.hashUrl);
      return{ok:true,kind:'url',body:body};
    }
    if(!sourceId||!path)return{ok:false,kind:'catalog',error:'The desktop source location is incomplete. Refresh Sources, then retry preparation.'};
    if(source&&(source.online===false||source.available===false))return{ok:false,kind:'catalog',error:'The desktop source is unavailable. Reconnect or re-share its folder, then retry.'};
    body.source=sourceId;body.path=path;
    return{ok:true,kind:'catalog',body:body};
  }

  return{build:build};
});
