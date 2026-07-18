(function (root, factory) {
  var policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  else root.BeanHouseBatchPolicy = policy;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var deliverableStates = ['queued', 'active', 'paused', 'reconnecting', 'error', 'canceled'];

  function isDeliverable(item) {
    return !!item && deliverableStates.indexOf(item.deliveryState || 'queued') !== -1;
  }

  function next(items, preferredId) {
    var list = Array.isArray(items) ? items : [];
    var preferred = list.find(function (item) { return item.id === preferredId && isDeliverable(item); });
    return preferred || list.find(isDeliverable) || null;
  }

  function reconnectDelay(attempt, base, ceiling, random) {
    var index = Math.max(1, Math.floor(Number(attempt) || 1));
    var start = Math.max(100, Number(base) || 750);
    var cap = Math.max(start, Number(ceiling) || 10000);
    var exponential = Math.min(cap, start * Math.pow(2, index - 1));
    // Jitter (cycle-7 M3): +/-25% spread desynchronizes reconnect storms when
    // many tabs/clients flap together. random is injectable for deterministic
    // tests; 0.5 reproduces the un-jittered exponential value exactly.
    var roll = typeof random === 'number' ? random : Math.random();
    var jittered = exponential * (0.75 + 0.5 * Math.min(1, Math.max(0, roll)));
    return Math.min(cap, Math.max(start, Math.round(jittered)));
  }

  function mayRecover(attempt, elapsedMs, maxAttempts, maxElapsedMs) {
    return Math.max(0, Number(attempt) || 0) < (Number(maxAttempts) || 6) &&
      Math.max(0, Number(elapsedMs) || 0) < (Number(maxElapsedMs) || 60000);
  }

  function mayAutoAdvance(options) {
    options = options || {};
    return !!options.enabled && !options.suspended && options.visible !== false && options.sameItem !== false && !!options.connected &&
      !!options.hasNext && !!options.transportReady && !options.active;
  }

  function statusAllowed(current,incoming,options) {
    options=options||{};
    var active=['preparing','transferring','paused','stalled','verifying','canceling'];
    if(active.indexOf(current)===-1)return false;
    if(incoming==='accepted')return current==='preparing'||current==='paused'&&!!options.resumePending;
    if(incoming==='progress')return ['preparing','transferring','paused','stalled'].indexOf(current)!==-1;
    if(incoming==='paused'||incoming==='stalled')return ['preparing','transferring','paused','stalled'].indexOf(current)!==-1;
    if(incoming==='complete')return current!=='canceling'&&(!!options.correlated||!!options.protocolStarted);
    if(incoming==='canceled'||incoming==='error')return true;
    return false;
  }

  function monotonicProgress(previous,next) {
    var before=Number(previous),after=Number(next);return Number.isFinite(after)&&after>=0&&(!Number.isFinite(before)||after>=before);
  }

  function routeGenerationMatches(current,received) { return received==null||Number(received)===Number(current); }

  function canApplyRemoteCandidate(hasRemoteDescription,currentGeneration,candidateGeneration) {
    return !!hasRemoteDescription && routeGenerationMatches(currentGeneration,candidateGeneration);
  }

  function bufferRemoteCandidate(pending,entry,limit) {
    if(!Array.isArray(pending))return false;
    var cap=Math.max(1,Math.floor(Number(limit)||128));
    if(pending.length>=cap)return false;
    pending.push(entry);return true;
  }

  function diagnosticPendingStart(events,lastUploadedId) {
    var list=Array.isArray(events)?events:[];
    if(!lastUploadedId)return Math.max(0,list.length-100);
    var index=list.findIndex(function(item){return item&&(item.event_id===lastUploadedId||item.id===lastUploadedId);});
    return index<0?Math.max(0,list.length-100):index+1;
  }

  function hasPendingDiagnostics(events,lastUploadedId) {
    var list=Array.isArray(events)?events:[];
    return diagnosticPendingStart(list,lastUploadedId)<list.length;
  }

  function deadlineExpired(startedAt,now,timeoutMs) {
    var started=Number(startedAt),current=Number(now),timeout=Number(timeoutMs);
    return Number.isFinite(started)&&started>0&&Number.isFinite(current)&&Number.isFinite(timeout)&&timeout>=0&&current-started>=timeout;
  }

  function shouldWarnBeforeUnload(active,items) {
    return !!active||(Array.isArray(items)&&items.some(function(item){
      return !!item&&(item.deliveryState||'queued')!=='complete';
    }));
  }

  function canStartTransfer(item) {
    return isDeliverable(item)&&!item.identityError&&item.preflight!=='checking';
  }

  function selectionSummary(counts,capacity) {
    counts=counts||{};
    var labels={added:'added',unsupported:'unsupported',empty:'empty',duplicate:'duplicate',capacity:'over capacity'};
    var parts=[];
    Object.keys(labels).forEach(function(key){var count=Math.max(0,Number(counts[key])||0);if(count)parts.push(count+' '+labels[key]);});
    if(Number.isFinite(Number(capacity)))parts.push(Math.max(0,Number(capacity))+' slots available');
    return parts.join(' · ')||'No new supported videos';
  }

  return {
    isDeliverable: isDeliverable,
    next: next,
    reconnectDelay: reconnectDelay,
    mayRecover: mayRecover,
    mayAutoAdvance: mayAutoAdvance,
    statusAllowed:statusAllowed,
    monotonicProgress:monotonicProgress,
    routeGenerationMatches:routeGenerationMatches,
    canApplyRemoteCandidate:canApplyRemoteCandidate,
    bufferRemoteCandidate:bufferRemoteCandidate,
    diagnosticPendingStart:diagnosticPendingStart,
    hasPendingDiagnostics:hasPendingDiagnostics,
    deadlineExpired:deadlineExpired,
    shouldWarnBeforeUnload:shouldWarnBeforeUnload,
    canStartTransfer:canStartTransfer,
    selectionSummary:selectionSummary
  };
});
