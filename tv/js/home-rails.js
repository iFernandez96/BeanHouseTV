(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseHomeRails=api;
})(this,function(){
  'use strict';

  var RAILS={continueWatching:true,recent:true},MAX_CLOCK_SKEW_MS=24*60*60*1000;

  function normalizeCutoff(value,now){
    var cutoff=Number(value),current=Number(now)||Date.now();
    return isFinite(cutoff)&&cutoff>0&&cutoff<=current+MAX_CLOCK_SKEW_MS?Math.floor(cutoff):0;
  }

  function normalizeState(raw,now){
    raw=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
    return{continueWatching:normalizeCutoff(raw.continueWatching,now),recent:normalizeCutoff(raw.recent,now)};
  }

  function clear(state,rail,at,now){
    var next=normalizeState(state,now);
    if(!RAILS[rail])return next;
    next[rail]=normalizeCutoff(at,now);
    return next;
  }

  function visibleAt(timestamp,cutoff){
    cutoff=Number(cutoff)||0;
    return cutoff<=0||(Number(timestamp)||0)>cutoff;
  }

  return{normalizeCutoff:normalizeCutoff,normalizeState:normalizeState,clear:clear,visibleAt:visibleAt};
});
