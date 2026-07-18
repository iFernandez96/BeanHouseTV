(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseAppControl=api;
})(this,function(){
  'use strict';

  // App-level control plane (docs/control-panel/app-control-protocol.md).
  // Pure command dispatch + telemetry framing: every avplay / tvaudiocontrol /
  // DOM effect lives behind the adapters the host app supplies, so this whole
  // table is testable in node against the shared golden fixtures.

  var PROTOCOL_NAME='beanhouse-app-remote',PROTOCOL_VERSION=1,PROTOCOL_MIN=1;
  var KEYMAP={back:10009,enter:13,up:38,down:40,left:37,right:39};
  var DPAD_KEYS={up:38,down:40,left:37,right:39,enter:13,back:10009};
  var SCROLL_KEYS={up:38,down:40,left:37,right:39};
  var SCREEN_ROUTES=['home','library','sources','settings','queue','transfers','devices','storage'];
  var TRANSPORT_ACTIONS=['play','pause','toggle','stop','next','prev'];
  var TELEMETRY_CHANNELS=['now-playing','screen','av-state','queue','health','volume','photo'];
  var CID_LIMIT=256,CID_TTL_MS=90000,POSITION_TICK_MS=900,SCROLL_REPEAT_MAX=25;

  function buildHello(options){
    options=options||{};
    var hello={
      type:'app-hello',
      protocol:{name:PROTOCOL_NAME,version:PROTOCOL_VERSION,min:PROTOCOL_MIN},
      app:{name:'BeanHouseTV',version:String(options.appVersion||'')},
      capabilities:{
        dpad:true,transport:true,seekTo:true,open:true,queue:true,navigate:true,scroll:true,
        audioTracks:true,subtitleOnOff:true,subtitleDelay:true,
        // Audio presets and subtitle size shipped in app 0.6.2; the host may
        // still gate them off, and volume is a runtime probe (tv.audio).
        subtitleSize:options.subtitleSize!==false,
        audioPreset:options.audioPreset!==false,
        volume:!!options.volume,
        mute:!!options.volume,
        telemetry:TELEMETRY_CHANNELS.slice()
      },
      keymap:{back:KEYMAP.back,enter:KEYMAP.enter,up:KEYMAP.up,down:KEYMAP.down,left:KEYMAP.left,right:KEYMAP.right}
    };
    // Additive session boot-id (network H1): lets the phone reset its telemetry
    // high-water marks when the TV app restarts. Absent = legacy behavior.
    if(options.session)hello.session=String(options.session);
    return hello;
  }

  // Seen-cid LRU (256 entries / 90 s TTL). A duplicate cid replays the cached
  // terminal ack and never re-executes (§5.7 idempotency).
  function createCidCache(options){
    options=options||{};
    var limit=Number(options.limit)>0?Number(options.limit):CID_LIMIT;
    var ttl=Number(options.ttlMs)>0?Number(options.ttlMs):CID_TTL_MS;
    var now=options.now||Date.now;
    var store={},order=[];
    function prune(at){
      while(order.length&&(order.length>limit||at-store[order[0]].at>ttl)){
        delete store[order[0]];order.shift();
      }
    }
    return{
      get:function(cid){
        prune(now());
        var entry=store[cid];
        if(!entry||now()-entry.at>ttl)return null;
        return entry;
      },
      remember:function(cid){
        if(!store[cid]){store[cid]={at:now(),ack:null};order.push(cid);}
        prune(now());
      },
      settle:function(cid,ack){if(store[cid])store[cid].ack=ack;},
      size:function(){prune(now());return order.length;}
    };
  }

  // Telemetry producer: monotonic seq per channel + the >=900 ms position gate
  // for the ~1 Hz now-playing tick while playing (§4.1).
  function createTelemetry(options){
    options=options||{};
    var send=options.send,now=options.now||Date.now,seq={},lastPositionAt=0;
    var session=options.session?String(options.session):'';
    return{
      emit:function(channel,data){
        seq[channel]=(seq[channel]||0)+1;
        var frame={type:'app-telemetry',channel:channel,seq:seq[channel],ts:now(),data:data};
        if(session)frame.session=session;
        if(send)send(frame);
        return frame;
      },
      positionTickDue:function(){
        var at=now();
        if(at-lastPositionAt<POSITION_TICK_MS)return false;
        lastPositionAt=at;
        return true;
      },
      markPositionEmitted:function(){lastPositionAt=now();},
      seq:function(channel){return seq[channel]||0;}
    };
  }

  // Panel-side helper mirrored here for contract tests: last-writer-wins state,
  // frames with seq <= the last accepted for that channel are dropped.
  function createTelemetryMirror(){
    var last={};
    return{
      accept:function(frame){
        if(!frame||frame.type!=='app-telemetry')return false;
        var channel=String(frame.channel||''),seq=Number(frame.seq)||0;
        if(seq<=(last[channel]||0))return false;
        last[channel]=seq;
        return true;
      },
      seq:function(channel){return last[channel]||0;}
    };
  }

  function createDispatcher(options){
    options=options||{};
    var adapters=options.adapters||{};
    var capabilities=options.capabilities||{};
    var sendAck=options.sendAck||function(){};
    var cids=createCidCache(options.cidCache);

    function outcome(phase,code,result){return{phase:phase,code:code||null,result:result===undefined?null:result};}
    function applied(result){return outcome('applied',null,result);}
    function ignored(code){return outcome('ignored',code);}
    function unsupported(code){return outcome('unsupported',code);}
    function failed(code){return outcome('failed',code);}

    function dpadGuard(){
      if(adapters.isPlaying())return null;
      if(adapters.hasFocusTargets&&!adapters.hasFocusTargets())return ignored('no-focus');
      return null;
    }

    // Optional prepare-window guard (AVPlay H2): while the host is between
    // open and prepared, playback commands get an explicit `ignored` terminal
    // ack instead of being silently swallowed against an IDLE player. Hosts
    // that do not supply isControllable keep the legacy behavior.
    function controllableGuard(){
      if(adapters.isControllable&&!adapters.isControllable())return ignored('preparing');
      return null;
    }

    var handlers={
      'dpad':function(args){
        var key=String(args&&args.key||'');
        if(key==='home'){
          if(adapters.isPlaying())return ignored('busy-playing');
          adapters.goHome();
          return applied();
        }
        var code=DPAD_KEYS[key];
        if(!code)return ignored('bad-arg');
        var guard=dpadGuard();
        if(guard)return guard;
        adapters.remoteKey(code);
        return applied();
      },
      'transport':function(args){
        var action=String(args&&args.action||'');
        if(TRANSPORT_ACTIONS.indexOf(action)<0)return ignored('bad-arg');
        // stop stays exempt: it is the escape hatch from a hung prepare.
        if(action!=='stop'&&adapters.isPlaying()){var busy=controllableGuard();if(busy)return busy;}
        if(action==='next'||action==='prev'){
          if(!adapters.queueLength())return ignored('empty-queue');
          if(!adapters.isPlaying())return ignored('not-playing');
          adapters.transport[action]();
          return applied();
        }
        if(!adapters.isPlaying())return ignored('not-playing');
        adapters.transport[action]();
        return applied();
      },
      'seek':function(args){
        var delta=Number(args&&args.deltaMs);
        if(!isFinite(delta)||delta===0)return ignored('bad-arg');
        if(!adapters.isPlaying())return ignored('not-playing');
        var seekBusy=controllableGuard();if(seekBusy)return seekBusy;
        adapters.seekBy(delta);
        return applied();
      },
      'seek-to':function(args){
        var position=Number(args&&args.positionMs);
        if(!isFinite(position)||position<0)return ignored('bad-arg');
        if(!adapters.isPlaying())return ignored('not-playing');
        var seekToBusy=controllableGuard();if(seekToBusy)return seekToBusy;
        var target=adapters.seekTo(position);
        if(typeof target!=='number')return failed('avplay-error');
        return applied({positionMs:target});
      },
      'open':function(args){
        var result=adapters.openMedia(args||{});
        if(result&&result.ok)return applied();
        if(result&&result.code==='bad-arg')return ignored('bad-arg');
        return failed(result&&result.code||'media-unavailable');
      },
      'navigate-to-screen':function(args){
        var target=String(args&&args.route||'');
        if(SCREEN_ROUTES.indexOf(target)<0)return ignored('bad-arg');
        if(adapters.isPlaying())return ignored('busy-playing');
        adapters.navigate(target);
        return applied();
      },
      'scroll':function(args){
        var code=SCROLL_KEYS[String(args&&args.dir||'')];
        if(!code)return ignored('bad-arg');
        var guard=dpadGuard();
        if(guard)return guard;
        var repeat=Math.max(1,Math.min(SCROLL_REPEAT_MAX,Math.round(Number(args&&args.repeat)||1)));
        for(var step=0;step<repeat;step++)adapters.remoteKey(code);
        return applied({repeat:repeat});
      },
      'set-audio-preset':function(args){
        if(capabilities.audioPreset===false)return unsupported('audio-preset-unimplemented');
        var presets=adapters.audioPresets||[];
        var preset=args&&typeof args.preset==='string'?String(args.preset).toLowerCase():null;
        // trackIndex is the protocol's preset alias (§3): an index into the
        // TV's advertised preset list, kept for fixture/panel compatibility.
        if(preset===null&&args&&isFinite(Number(args.trackIndex)))preset=presets[Number(args.trackIndex)]||null;
        if(!preset||presets.indexOf(preset)<0)return ignored('bad-arg');
        if(!adapters.isPlaying())return ignored('not-playing');
        var presetBusy=controllableGuard();if(presetBusy)return presetBusy;
        var result=adapters.setAudioPreset(preset);
        if(result&&result.ok)return applied({preset:preset});
        return failed(result&&result.code||'internal');
      },
      'set-subtitle':function(args){
        args=args||{};
        var acted=false;
        if((args.mode!==undefined||args.delayMs!==undefined)&&adapters.isPlaying()){var subtitleBusy=controllableGuard();if(subtitleBusy)return subtitleBusy;}
        if(args.mode!==undefined){
          var mode=String(args.mode||'');
          if(['off','embedded','external'].indexOf(mode)<0)return ignored('bad-arg');
          if(!adapters.isPlaying())return ignored('not-playing');
          var changed;
          if(mode==='off')changed=adapters.setSubtitleOff();
          else{
            var index=Math.round(Number(args.index)||0);
            if(index<0)return ignored('bad-arg');
            changed=mode==='external'?adapters.setSubtitleExternal(index):adapters.setSubtitleEmbedded(index);
          }
          if(!changed)return failed('avplay-error');
          acted=true;
        }
        if(args.delayMs!==undefined){
          if(!isFinite(Number(args.delayMs)))return ignored('bad-arg');
          if(!adapters.isPlaying())return ignored('not-playing');
          if(!adapters.setSubtitleDelay(Number(args.delayMs)))return failed('avplay-error');
          acted=true;
        }
        if(args.sizePct!==undefined){
          if(capabilities.subtitleSize===false)return unsupported('subtitle-size-unimplemented');
          var pct=Number(args.sizePct);
          if(!isFinite(pct)||pct<=0)return ignored('bad-arg');
          var size=adapters.setSubtitleSize(pct);
          if(!size||!size.ok)return failed('internal');
          return applied({sizePct:size.sizePct});
        }
        if(!acted)return ignored('bad-arg');
        return applied();
      },
      // Photo push (IMAGE-VIEWING.md §2): the lightweight path — no prepare/
      // queue ceremony. The host adapter opens the #photo viewer immediately;
      // hosts without the adapters stay honest with an `unsupported` terminal.
      'photo-show':function(args){
        if(!adapters.showPhoto)return unsupported('photo-unimplemented');
        var result=adapters.showPhoto(args||{});
        if(result&&result.ok)return applied({photoSessionId:result.photoSessionId,index:result.index,total:result.total});
        return ignored(result&&result.code||'bad-arg');
      },
      'photo-nav':function(args){
        if(!adapters.photoNav)return unsupported('photo-unimplemented');
        var result=adapters.photoNav(args||{});
        if(result&&result.ok)return applied({index:result.index,total:result.total});
        return ignored(result&&result.code||'bad-arg');
      },
      'set-volume':function(args){
        if(!capabilities.volume)return unsupported('volume-unavailable');
        var level=Number(args&&args.level);
        if(!isFinite(level))return ignored('bad-arg');
        level=Math.max(0,Math.min(100,Math.round(level)));  // clamp and apply, never reject
        var result=adapters.setVolume(level);
        if(result&&result.ok)return applied({level:result.level,muted:!!result.muted});
        return failed('audio-api-error');
      },
      'set-mute':function(args){
        if(!capabilities.volume)return unsupported('volume-unavailable');
        if(!args||typeof args.muted!=='boolean')return ignored('bad-arg');
        var result=adapters.setMute(args.muted);
        if(result&&result.ok)return applied({level:result.level,muted:!!result.muted});
        return failed('audio-api-error');
      }
    };

    function ackFrame(msg,phase,code,result){
      var frame={
        type:'app-ack',
        cid:String(msg.cid||''),
        targetConnectionId:String(msg.senderConnectionId||''),
        phase:phase,
        code:code||null,
        message:null
      };
      if(result!==null&&result!==undefined)frame.result=result;
      return frame;
    }

    function dispatch(msg){
      if(!msg||typeof msg!=='object')return null;
      var cid=String(msg.cid||'');
      if(!cid)return null;  // the server rejects cid-less commands; never ack them
      var seen=cids.get(cid);
      if(seen){
        // Duplicate cid (retransmit): replay the cached terminal ack, do not
        // re-execute. In-flight duplicates (no terminal yet) are dropped.
        if(seen.ack)sendAck(seen.ack);
        return seen.ack;
      }
      cids.remember(cid);
      sendAck(ackFrame(msg,'received'));  // received BEFORE the guard runs (§5.7)
      var handler=handlers[String(msg.name||'')],result;
      if(!handler)result=unsupported('unknown-command');
      else{
        try{result=handler(msg.args);}
        catch(error){result=outcome('failed','internal');}
      }
      var terminal=ackFrame(msg,result.phase,result.code,result.result);
      cids.settle(cid,terminal);
      sendAck(terminal);
      return terminal;
    }

    return{dispatch:dispatch,commandNames:Object.keys(handlers),cidCache:cids};
  }

  return{
    PROTOCOL:{name:PROTOCOL_NAME,version:PROTOCOL_VERSION,min:PROTOCOL_MIN},
    KEYMAP:KEYMAP,
    DPAD_KEYS:DPAD_KEYS,
    SCREEN_ROUTES:SCREEN_ROUTES,
    TRANSPORT_ACTIONS:TRANSPORT_ACTIONS,
    TELEMETRY_CHANNELS:TELEMETRY_CHANNELS,
    buildHello:buildHello,
    createCidCache:createCidCache,
    createTelemetry:createTelemetry,
    createTelemetryMirror:createTelemetryMirror,
    createDispatcher:createDispatcher
  };
});
