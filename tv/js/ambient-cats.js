(function(root,factory){
  'use strict';
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.BeanHouseAmbientCats=api;
})(typeof window!=='undefined'?window:this,function(){
  'use strict';
  var STATES=['sleep','coco-climb','wake','red-dot','playfight','settle'];

  function normalizeState(value){return STATES.indexOf(value)>=0?value:'sleep';}
  function nextState(value){var index=STATES.indexOf(normalizeState(value));return STATES[(index+1)%STATES.length];}
  function positiveDuration(value,fallback){value=Number(value);return isFinite(value)&&value>0?Math.round(value):fallback;}

  function create(options){
    options=options||{};
    var now=options.now||function(){return Date.now();};
    var setTimer=options.setTimer||function(callback,delay){return setTimeout(callback,delay);};
    var clearTimer=options.clearTimer||function(timer){clearTimeout(timer);};
    var onScene=typeof options.onScene==='function'?options.onScene:function(){};
    var durationFor=typeof options.durationFor==='function'?options.durationFor:function(){return 1000;};
    var state='sleep',cycle=0,running=false,timer=null,dueAt=0,remaining=positiveDuration(durationFor(state,cycle),1000),presentation=0;

    function snapshot(reason){return{state:state,cycle:cycle,running:running,dueAt:dueAt,remaining:remaining,reason:reason||'snapshot'};}
    function emit(reason,after){var token=++presentation,finished=false;function ready(){if(finished||token!==presentation||!running)return;finished=true;if(after)after();}onScene(state,snapshot(reason),ready);if(onScene.length<3)ready();}
    function cancel(){if(timer!==null)clearTimer(timer);timer=null;}
    function schedule(){cancel();if(!running)return;remaining=positiveDuration(remaining,positiveDuration(durationFor(state,cycle),1000));dueAt=now()+remaining;timer=setTimer(advance,remaining);}
    function advance(){cancel();if(!running)return;dueAt=0;state=nextState(state);if(state==='sleep')cycle++;remaining=positiveDuration(durationFor(state,cycle),1000);emit('transition',schedule);}
    function start(){var resuming=dueAt>0;if(running)return snapshot('running');running=true;if(remaining<=0)remaining=positiveDuration(durationFor(state,cycle),1000);if(resuming)schedule();else emit('start',schedule);return snapshot(resuming?'resume':'start');}
    function pause(){if(running){if(dueAt>0)remaining=Math.max(1,dueAt-now());running=false;presentation++;cancel();}return snapshot('pause');}
    function reset(){cancel();presentation++;state='sleep';cycle=0;running=false;dueAt=0;remaining=positiveDuration(durationFor(state,cycle),1000);onScene(state,snapshot('reset'),function(){});return snapshot('reset');}
    function refresh(){emit('refresh');return snapshot('refresh');}
    function stop(){cancel();presentation++;running=false;dueAt=0;return snapshot('stop');}

    return{start:start,resume:start,pause:pause,reset:reset,refresh:refresh,stop:stop,snapshot:snapshot,advance:advance};
  }

  return{STATES:STATES.slice(),normalizeState:normalizeState,nextState:nextState,create:create};
});
