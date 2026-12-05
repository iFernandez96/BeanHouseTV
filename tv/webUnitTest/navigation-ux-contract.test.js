'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const css=fs.readFileSync(require.resolve('../css/app.css'),'utf8');

test('TV navigation loads the deterministic spatial engine before the app',()=>{
  assert(html.indexOf('js/spatial-navigation.js')>0);
  assert(html.indexOf('js/spatial-navigation.js')<html.indexOf('js/app.js'));
  assert(app.includes('preferredSidebar:document.querySelector(\'.nav-item.active:not([disabled])\')'));
});

test('page entry prioritizes usable primary controls',()=>{
  assert(app.includes("route==='sources'&&remoteSourceId===null"));
  assert(app.includes("[data-source]:not([disabled])"));
  assert(app.includes("route==='library'"));
  assert(app.includes("route==='library')first=page.querySelector('.library-grid [data-detail]:not([disabled])')"));
  assert(!app.includes("first=page.querySelector('[data-queue-command=\"library-play-all\"]"),'Library must not open on Play all');
  assert(app.includes("[data-device-source]:not([disabled]),[data-action=\"refresh-devices\"]:not([disabled])"));
  assert(app.includes("[data-queue-control$=\":play\"]:not([disabled]),[data-queue-control$=\":replay\"]:not([disabled])"));
  assert(app.includes("[data-transfer=\"resume\"]:not([disabled]),[data-transfer=\"retry\"]:not([disabled]),[data-transfer=\"pause\"]:not([disabled])"));
  assert(app.includes("route==='queue')first="));
  assert(app.includes("route==='transfers')first="));
  assert(app.includes("button:not([disabled]):not(.danger),input:not([disabled])"));
  assert(app.includes("document.querySelector('.nav-item.active:not([disabled])');if(first)first.focus();"));
});

test('remote repeat bursts and audit state are bounded',()=>{
  assert(app.includes('key_repeat_suppressed'));
  assert(app.includes('now-lastRemoteKeyAt'));
  assert(app.includes('if(!duplicate){lastRemoteKey=key;lastRemoteKeyAt=now;}'));
  assert(app.includes("msg.command==='reset-home'"));
  assert(app.includes("key==='stream'?'[media]'"));
});

test('rapid intentional D-pad input remains responsive and focus decisions are explainable',()=>{
  assert(app.includes("event.repeat){duplicate=key===lastRemoteKey&&elapsed<38"));
  assert(app.includes("else{duplicate=key===lastRemoteKey&&elapsed<24"));
  assert(app.includes('spatialNavigation.decide'));
  assert(app.includes('strategy:decision.strategy'));
  assert(app.includes('from_row:decision.fromRow,to_row:decision.toRow'));
});

test('source search, filter, and sort keep their focus after asynchronous catalog reloads',()=>{
  assert(app.includes("pendingSourceControl={key:'sourceView',value:kind}"));
  assert(app.includes("pendingSourceControl={key:'sourceSearch',value:'search'}"));
  assert(app.includes("search.dataset.sourceSearch='search'"));
  assert(app.includes("if(route==='sources'&&pendingSourceControl)"));
  assert(app.includes('if(restoreFocusedControl(pending))return'));
});

test('rerenders retain stable identities for source cards and toolbar controls',()=>{
  const start=app.indexOf('function focusedControl');
  const end=app.indexOf('function restoreFocusedControl',start);
  const identitySource=app.slice(start,end);
  ['stream','sourceDir','sourceView','sourceSearch','sourcePage','libraryPage','storageSelect'].forEach(key=>assert(identitySource.includes(`'${key}'`),key));
});

test('focus candidates exclude hidden and pointer-inert controls',()=>{
  assert(app.includes("item.getAttribute&&item.getAttribute('aria-hidden')==='true'"));
  assert(app.includes("style.visibility!=='hidden'&&style.pointerEvents!=='none'"));
});

test('details group viewing actions before management and destructive actions',()=>{
  const start=app.indexOf('function arrangeDetailActions');
  const end=app.indexOf('enhancePlaybackQueueActions=function',start);
  const order=app.slice(start,end);
  assert(start>0&&end>start);
  assert(order.indexOf('detail-next')<order.indexOf('favorite'));
  assert(order.indexOf('detail-add')<order.indexOf('watched'));
  assert(order.indexOf('watched')<order.indexOf('delete'));
  assert(order.indexOf('delete')<order.indexOf('library-back'));
});

test('live device updates retain the existing source grid',()=>{
  assert(app.includes("provided=(remoteSources||[]).concat(deviceSources||[])"));
  assert(app.includes('remoteSources=mergeSourceDevices([])'));
});

test('Home rails exclude unavailable history before limiting visible cards',()=>{
  assert(app.includes('function homeEntryAvailable(entry)'));
  assert(app.includes("eligible=function(entry,rail){return visible(entry,rail)&&homeEntryAvailable(entry);}"));
  assert(app.includes("filter(function(entry){return eligible(entry,'recent');}).sort(function(a,b){return b.sort-a.sort;}).slice(0,4)"));
  assert(app.includes("filter(function(entry){return eligible(entry,'continueWatching');}).sort(function(a,b){return b.sort-a.sort;}).slice(0,4)"));
  assert(!app.includes("disabled=!availability.available?' disabled':''"));
});

test('TV copy stays visual and information-dense',()=>{
  assert(!html.includes('class="house-label"'));
  assert(!html.includes('class="housemates"'));
  assert(!html.includes('<footer>'));
  assert(!app.includes('Everything feels better at home.'));
  assert(!app.includes('Browse and stream without using TV storage.'));
  assert(html.includes('<div class="brand" aria-label="BeanHouseTV"><img src="assets/beanhouse-cats.png"'));
  assert(app.includes('assets/beanhouse-cats.png'));
  assert.equal((app.match(/assets\/beanhouse-cats\.png/g)||[]).length,1);
  ['library','source','transfer','device','queue','storage'].forEach(icon=>assert(app.includes(`data-ui-icon="${icon}"`)));
  assert(app.includes('decorateUiIcons(page)'));
  assert(app.includes("library.length+' saved"));
  assert(app.includes("storage.free+' <small>free"));
});

test('Home uses dedicated non-interactive sleeping and Z animations for every cat',()=>{
  assert(app.includes('function sleepingCatMarkup(name)'));
  assert(app.includes("sleepingCatMarkup('coco')+sleepingCatMarkup('panther')+sleepingCatMarkup('mushu')"));
  assert(app.includes('(prefers-reduced-motion: reduce)'));
  assert(css.includes('.home-sleepers{'));
  assert(css.includes('pointer-events:none'));
  ['panther','coco','mushu'].forEach(name=>{
    ['sleeping.gif','sleeping.png','zzz.gif','zzz.png'].forEach(file=>{
      assert(fs.existsSync(path.join(__dirname,'..','assets',name+'-'+file)),name+' '+file+' asset must exist');
    });
    assert(css.includes('.home-sleeper-'+name));
  });
});

test('Home ambience defaults to sleep and exposes one lifecycle scene at a time',()=>{
  assert(app.includes('function playfulCatMarkup()'));
  assert(app.includes("ambientPictureMarkup('playfight','cats-playfight'"));
  assert(app.includes("data-ambient-src=\"assets/'+file+'.gif\""));
  assert(app.includes("data-ambient-fallback=\"assets/'+file+'.png\""));
  assert(app.includes('<div class="home-cat-scenes">'));
  assert(app.includes("ambientCats.create({durationFor:ambientDuration"));
  assert(app.includes("if(scene==='sleep')return cycle?40000+Math.floor(Math.random()*20001):45000"));
  assert(app.includes("if(scene==='coco-climb')return 9300"));
  assert(app.includes("if(scene==='wake')return 11460"));
  assert(app.includes("if(scene==='red-dot')return 15380"));
  assert(app.includes("if(scene==='playfight')return 12380"));
  assert(app.includes("if(scene==='settle')return 13680"));
  assert.doesNotMatch(app,/\breturn\d/,'scene durations must remain valid return statements after minification');
  assert(css.includes('.home-cat-scenes{'));
  assert(css.includes('.ambient-scene.ambient-active'));
  assert(css.includes('.home-stage[data-ambient-scene="coco-climb"] .home-sleeper-coco'));
  ['cats-playfight.gif','cats-playfight.png','cats-wake.gif','cats-wake.png','cats-red-dot.gif','cats-red-dot.png','cats-settle.gif','cats-settle.png','coco-recent-climb.gif','coco-recent-climb.png'].forEach(file=>{
    assert(fs.existsSync(path.join(__dirname,'..','assets',file)),file+' asset must exist');
  });
});

test('route ambience uses only genuine Library and idle Transfer space',()=>{
  assert(app.includes("visible.length<=4?routeAmbientMarkup('panther-library-patrol','library-panther-patrol')"));
  assert(app.includes("else live='<div class=\"empty transfer-idle\""));
  assert(app.includes("routeAmbientMarkup('mushu-transfer-parcel','transfer-mushu-parcel')"));
  assert(app.includes("route==='library'&&page.querySelector('.library-panther-patrol')"));
  assert(app.includes("route==='transfers'&&page.querySelector('.transfer-mushu-parcel')"));
  assert(css.includes('.route-ambient{'));
  assert(css.includes('pointer-events:none'));
  ['panther-library-patrol.gif','panther-library-patrol.png','mushu-transfer-parcel.gif','mushu-transfer-parcel.png'].forEach(file=>{
    assert(fs.existsSync(path.join(__dirname,'..','assets',file)),file+' asset must exist');
  });
});

test('ambient lifecycle is observable, steerable, motion-aware, and cleaned up',()=>{
  ['ambient-reset','ambient-next','ambient-pause','ambient-resume'].forEach(command=>assert(app.includes("msg.command==='"+command+"'")));
  assert(app.includes('ambient:ambientAuditSnapshot()'));
  assert(app.includes("image.closest('[data-ambient-scene-name],.route-ambient')"));
  assert(app.includes('naturalWidth:Number(image.naturalWidth)||0'));
  assert(app.includes("ambientMotionQuery.addEventListener('change',ambientMotionHandler)"));
  assert(app.includes('function destroyAmbient()'));
  assert(app.includes('destroyAmbient();clearTimeout(signalReconnectTimer)'));
  assert(app.includes('restarting a full sleep interval.'));
  assert(app.includes('ambientDirector.reset();syncAmbientDirector();'));
  assert(!app.includes('ambientPreloads'));
});

test('route and Home remount resets avoid truncated GIF playback while backgrounding pauses',()=>{
  assert(app.includes("if(route!=='home'||playing){ambientLoadGeneration++"));
  assert(app.includes("function suspendAmbientForPlayback(stage)"), 'playback must have a dedicated ambient suspension path');
  assert(app.includes("stage.querySelectorAll('img[data-ambient-src],img[data-sleep-src]')"), 'playback suspension must unload cat GIFs');
  assert(app.includes("image.removeAttribute('src')"), 'playback suspension must stop animated image decoding');
  assert(app.includes("playing=true;document.body.classList.add('playing');syncAmbientDirector();syncRouteAmbient();document.body.offsetWidth;"), 'the hidden app layer must be flushed before AVPlay opens');
  assert(css.includes('.playing > .ambient,.playing > .ambient-grain,.playing > .sidebar,.playing > .shell { display:none!important; }'), 'the app layer must be removed from layout during playback');
  assert(css.includes('.playing .home-cat-scenes,.playing .route-ambient { display:none!important; }'), 'ambient artwork needs an explicit playback visibility guard');
  assert(app.includes('if(playing||document.hidden||ambientReducedMotion())return'), 'route ambience must stay parked throughout playback');
  assert(app.includes("if(snapshot.state!=='sleep'||snapshot.running)director.reset()"));
  assert(app.includes("if(document.hidden){ambientLoadGeneration++;director.reset();applyAmbientScene(stage,'sleep');return;}"));
  assert(app.includes("operation:'diagnostic_pause_parked'")||app.includes("'diagnostic_pause_parked'"));
  assert(app.includes("ambientStageNode!==stage)&&director.snapshot().state!=='sleep')director.reset()"));
  assert(app.includes("previousScene==='sleep'||previousScene==='coco-climb'"));
});
