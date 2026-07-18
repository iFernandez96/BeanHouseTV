(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseSubtitleRender=api;
})(this,function(){
  'use strict';

  var MAX_CUE_CHARS=500,MAX_CUE_LINES=4,DEFAULT_CUE_MS=4000,MAX_CUE_MS=10000;

  // Subtitle size tiers at 1080p. Medium matches the historical fixed 40px
  // cue, so the default renders exactly like the pre-setting builds. pct is
  // relative to medium (=100) — the unit the control panel's av-state
  // telemetry (sizePct) and set commands use.
  var SUBTITLE_SIZE_TIERS=['small','medium','large','huge'],
      SUBTITLE_SIZE_PX={small:28,medium:40,large:54,huge:68},
      SUBTITLE_SIZE_LABELS={small:'Small',medium:'Medium',large:'Large',huge:'Huge'},
      DEFAULT_SUBTITLE_SIZE='medium';

  // Accepts a tier name (any case) or a numeric pct; numbers snap to the
  // nearest tier and junk degrades to the default, never to a raw value.
  function normalizeSubtitleSize(value){
    if(typeof value==='number'||/^\d+(\.\d+)?$/.test(String(value==null?'':value).trim())){
      var pct=Number(value),best=DEFAULT_SUBTITLE_SIZE,gap=Infinity;
      if(isFinite(pct)&&pct>0)SUBTITLE_SIZE_TIERS.forEach(function(tier){
        var diff=Math.abs(subtitleSizePct(tier)-pct);
        if(diff<gap){gap=diff;best=tier;}
      });
      return best;
    }
    var tier=String(value==null?'':value).toLowerCase().trim();
    return SUBTITLE_SIZE_TIERS.indexOf(tier)>=0?tier:DEFAULT_SUBTITLE_SIZE;
  }
  function subtitleSizePx(tier){return SUBTITLE_SIZE_PX[normalizeSubtitleSize(tier)];}
  function subtitleSizePct(tier){return Math.round(SUBTITLE_SIZE_PX[SUBTITLE_SIZE_TIERS.indexOf(tier)>=0?tier:DEFAULT_SUBTITLE_SIZE]/SUBTITLE_SIZE_PX[DEFAULT_SUBTITLE_SIZE]*100);}
  function subtitleSizeLabel(tier){return SUBTITLE_SIZE_LABELS[normalizeSubtitleSize(tier)];}

  // Strip BOM and normalize CRLF / lone CR to LF so AVPlay's parser and the
  // cache validators see the same bytes. Returns {text, changed}.
  function normalizeSubtitleText(input){
    var text=String(input==null?'':input),normalized=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    return{text:normalized,changed:normalized!==text};
  }

  function escapeHtml(value){
    return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // Convert one cue payload (SRT text or firmware-provided string, possibly
  // containing <br>, \n, SRT tags and ASS override blocks) into safe HTML:
  // <i>/<b>/<u> survive, everything else is stripped, lines become <br>.
  function sanitizeCueMarkup(input){
    var text=String(input==null?'':input);
    if(!text)return'';
    text=text.replace(/\r\n?/g,'\n').replace(/<br\s*\/?\s*>/gi,'\n');
    text=text.replace(/\{\\[^}]*\}/g,'');// ASS/SSA override blocks {\an8}{\i1}
    var lines=text.split('\n').map(function(line){return line.trim();}).filter(function(line){return!!line;}).slice(0,MAX_CUE_LINES);
    var html=lines.map(function(line){
      if(line.length>MAX_CUE_CHARS)line=line.slice(0,MAX_CUE_CHARS);
      // Tokenize on tags so markup never reaches the DOM raw.
      return line.replace(/<\s*(\/?)\s*([a-z]+)[^<>]*>/gi,function(tag,slash,rawName){
        var name=String(rawName).toLowerCase();
        if(name==='i'||name==='b'||name==='u')return'<'+slash+name+'>';
        return'';
      }).split(/(<\/?[ibu]>)/).map(function(part){
        return /^<\/?[ibu]>$/.test(part)?part:escapeHtml(part);
      }).join('');
    }).join('<br>');
    // Balance: close any tags left open so a stray <i> cannot leak styling.
    ['i','b','u'].forEach(function(name){
      var open=(html.match(new RegExp('<'+name+'>','g'))||[]).length,close=(html.match(new RegExp('</'+name+'>','g'))||[]).length;
      while(close>open){html=html.replace('</'+name+'>','');close--;}
      while(open>close){html+='</'+name+'>';close++;}
    });
    return html;
  }

  // Ordered path forms to try with setExternalSubtitlePath. The SDK documents
  // a local URI; firmwares differ on raw absolute path vs file:// acceptance.
  // Raw path first (matches the historically staged behavior), file:// next.
  function subtitlePathForms(path){
    var value=String(path||''),forms=[];
    if(!value)return forms;
    if(/^file:\/\//i.test(value)){
      var raw=value.replace(/^file:\/\//i,'');
      try{raw=decodeURI(raw);}catch(ignore){}
      if(raw.charAt(0)==='/')forms.push({form:'raw',path:raw});
      forms.push({form:'file_uri',path:value});
      return forms;
    }
    if(value.charAt(0)!=='/')return forms;
    forms.push({form:'raw',path:value});
    forms.push({form:'file_uri',path:'file://'+encodeURI(value).replace(/#/g,'%23')});
    return forms;
  }

  function clampCueDuration(duration){
    var value=Number(duration);
    if(!isFinite(value)||value<=0)return DEFAULT_CUE_MS;
    return Math.min(value,MAX_CUE_MS);
  }

  // Cue display state machine. The app owns the DOM and timers; this owns the
  // decisions: what is visible, when it expires, and which events clear it.
  function createCueState(options){
    options=options||{};
    var now=options.now||Date.now,state={visible:false,html:'',expiresAt:0,shownCount:0,lastClearReason:'init'};
    function snapshot(){return{visible:state.visible,html:state.html,expiresAt:state.expiresAt,shownCount:state.shownCount,lastClearReason:state.lastClearReason};}
    function clear(reason){
      var was=state.visible;
      state.visible=false;state.html='';state.expiresAt=0;state.lastClearReason=String(reason||'clear');
      return was;
    }
    function show(rawText,durationMs){
      var html=sanitizeCueMarkup(rawText);
      if(!html){clear('empty_cue');return snapshot();}
      state.visible=true;
      state.html=html;
      state.expiresAt=now()+clampCueDuration(durationMs);
      state.shownCount++;
      return snapshot();
    }
    function tick(time){
      if(state.visible&&(time===undefined?now():time)>=state.expiresAt)clear('expired');
      return snapshot();
    }
    return{
      show:show,
      tick:tick,
      clear:function(reason){clear(reason);return snapshot();},
      onSeek:function(){clear('seek');return snapshot();},
      onSuspend:function(){clear('suspend');return snapshot();},
      onTrackChange:function(){clear('track_change');return snapshot();},
      snapshot:snapshot
    };
  }

  return{
    normalizeSubtitleText:normalizeSubtitleText,
    normalizeSubtitleSize:normalizeSubtitleSize,
    subtitleSizePx:subtitleSizePx,
    subtitleSizePct:subtitleSizePct,
    subtitleSizeLabel:subtitleSizeLabel,
    SUBTITLE_SIZE_TIERS:SUBTITLE_SIZE_TIERS,
    DEFAULT_SUBTITLE_SIZE:DEFAULT_SUBTITLE_SIZE,
    sanitizeCueMarkup:sanitizeCueMarkup,
    subtitlePathForms:subtitlePathForms,
    clampCueDuration:clampCueDuration,
    createCueState:createCueState,
    DEFAULT_CUE_MS:DEFAULT_CUE_MS,
    MAX_CUE_MS:MAX_CUE_MS
  };
});
