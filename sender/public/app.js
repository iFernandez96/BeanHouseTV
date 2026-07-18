(function () {
  'use strict';

  var ws;
  var pc;
  var channel;
  var file;
  var staged = [];
  var history = [];
  var activeQueueId = null;
  var nativeOffer = null;
  var code = 'DIRECT';
  var connected = false;
  var connectionState = 'idle';
  var transferState = 'idle';
  var cancelRequested = false;
  var transferId = null;
  var wantsConnection = false;
  var stoppedByUser = false;
  var resumeAfterVisibility = false;
  var reconnectTimer = null;
  var transferTimer = null;
  var disconnectTimer = null;
  var busyRetryTimer = null;
  var reconnectAttempt = 0;
  var registrationPending = false;
  var socketOpenedAt = 0;
  var lastInboundAt = 0;             // H1: bumped on every server frame (incl. tick)
  var SILENCE_LIMIT_MS = 90000;      // H1: 3 missed 30s server ticks = dead link
  var peerStartedAt = 0;

  var transferStartedAt = 0;
  var lastProgressAt = 0;
  var activeFingerprint = '';
  var resumeOffset = 0;
  var directPending = {};
  var pauseRequested = false;
  var resumeWhenConnected = false;
  var streamGeneration = 0;
  var routeGeneration = 0;
  var pendingRemoteCandidates = [];
  var transferAttemptGeneration = 0;
  var activeAttempt = null;
  var beginPending = false;
  var nativeControlPending = '';
  var nativeControlTimer = null;
  var routeRecoveryTimer = null;
  var routeRecoveryAttempt = 0;
  var routeRecoveryStartedAt = 0;
  var autoAdvanceTimer = null;
  var autoAdvanceTicker = null;
  var autoAdvanceDeadline = 0;
  var autoAdvanceSuspended = false;
  var autoAdvanceEnabled = true;
  var diagnosticFlushTimer = null;
  var diagnosticFlushActive = false;
  var diagnosticFlushImmediateAfterActive = false;
  var diagnosticLastUploaded = '';
  var diagnosticHealth = { lastSuccess: 0, lastFailure: 0, retryAt: 0, dropped: 0, error: '' };
  var preflightQueue = [];
  var activePreflights = 0;
  var preflightSequence = 0;
  var sourceLoadGeneration = 0;
  var sourceValidationGeneration = 0;
  var sourceValidationPending = false;
  var sourceMutationGeneration = 0;
  var sourceAddPending = false;
  var sourcePendingIds = new Set();
  var sourceFocusRequest = null;
  var sourceDialogRequest = null;
  var fileIdentityCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  var storageUnreadKeys = Object.create(null);
  var appVersion = 'browser-0.7.0';
  var StructuredLog = window.BeanHouseStructuredLog;
  var browserLogger = StructuredLog.createLogger({ dedupMs: 250, rateMax: 100, maxEntries: 256 });
  var sharedSources = [];
  var sessionId = randomId();
  var deviceId = loadDeviceId();
  var clientEvents = storageJsonArray('beanhouse:courier-diagnostics','browser diagnostics',validDiagnosticEvent,1000,true);
  history = storageJsonArray('beanhouse:courier-history','transfer history',validHistoryEntry,50,false);
  diagnosticLastUploaded = storageRead('beanhouse:courier-diagnostics-uploaded','diagnostic upload cursor') || '';
  directPending = storageJsonMap('beanhouse:courier-direct-pending','resume checkpoints',validDirectPendingEntry);
  if(compactDirectPending())storageWrite('beanhouse:courier-direct-pending',JSON.stringify(directPending),'resume checkpoints');
  var restoredDiagnosticHealth=storageJson('beanhouse:courier-diagnostics-health',{},'diagnostic health',validDiagnosticHealth);delete restoredDiagnosticHealth.persistenceFailures;delete restoredDiagnosticHealth.recoveryNotices;
  diagnosticHealth = Object.assign(diagnosticHealth,restoredDiagnosticHealth);
  autoAdvanceEnabled = storageRead('beanhouse:courier-auto-advance','batch preference') !== 'false';

  var $ = function (id) { return document.getElementById(id); };
  var connection = $('connection');
  var pairForm = $('pair-form');
  var pairButton = $('pair-button');
  var pairMessage = $('pair-message');
  var fileCard = $('file-card');
  var sendCard = $('send-card');
  var fileInput = $('file');
  var drop = $('drop');
  var selection = $('selection');
  var queueElement = $('queue');
  var queueMessage = $('queue-message');
  var clearButton = $('clear');
  var sendButton = $('send');
  var pauseButton = $('pause');
  var cancelButton = $('cancel');
  var stopAutoButton = $('stop-auto');
  var autoAdvanceToggle = $('auto-advance');
  var progressWrap = $('progress-wrap');
  var progressTrack = $('progress-track');
  var progress = $('progress');
  var progressLabel = $('progress-label');
  var progressValue = $('progress-value');
  var transferAnnouncement = $('transfer-announcement');
  var queueHelp = $('queue-help');
  var exportDiagnostics = $('export-diagnostics');
  var diagnosticHealthElement = $('diagnostic-health');
  var historyElement = $('history');
  var historyEmpty = $('history-empty');
  var clearHistoryButton = $('clear-history');
  var historyHeading = $('history-heading');
  var historyMessage = $('history-message');
  var thumbnailCanvas = $('thumbnail-canvas');
  var sourceForm = $('source-form');
  var sourceName = $('source-name');
  var sourcePath = $('source-path');
  var sourceList = $('source-list');
  var sourceEmpty = $('source-empty');
  var sourceMessage = $('source-message');
  var refreshSourcesButton = $('refresh-sources');
  var validateSourceButton = $('validate-source');
  var addSourceButton = $('add-source');
  var sourceDialog = $('source-dialog');
  var sourceDialogTitle = $('source-dialog-title');
  var sourceDialogDescription = $('source-dialog-description');
  var sourceDialogNameField = $('source-dialog-name-field');
  var sourceDialogName = $('source-dialog-name');
  var sourceDialogCancel = $('source-dialog-cancel');
  var sourceDialogConfirm = $('source-dialog-confirm');
  var BatchPolicy = window.BeanHouseBatchPolicy;
  autoAdvanceToggle.checked = autoAdvanceEnabled;

  function randomId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (value) { return ('0' + value.toString(16)).slice(-2); }).join('');
  }

  function validDiagnosticEvent(item){return !!item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.event_id==='string'&&item.event_id.length>0;}
  function isMessageObject(item){return !!item&&typeof item==='object'&&!Array.isArray(item);}
  function validHistoryEntry(item){return !!item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.name==='string'&&item.name.trim().length>0&&Number.isFinite(item.size)&&item.size>0&&['complete','error','canceled'].indexOf(item.state)!==-1&&typeof item.finishedAt==='string'&&Number.isFinite(Date.parse(item.finishedAt))&&(item.elapsedMs==null||Number.isFinite(item.elapsedMs)&&item.elapsedMs>=0)&&(item.message==null||typeof item.message==='string')&&(item.transport==null||typeof item.transport==='string');}
  function validDirectPendingEntry(item,key){return !!item&&typeof item==='object'&&!Array.isArray(item)&&typeof item.transferId==='string'&&item.transferId.length>0&&typeof item.fingerprint==='string'&&item.fingerprint.length>0&&key===item.fingerprint&&typeof item.name==='string'&&item.name.length>0&&Number.isFinite(item.size)&&item.size>0&&Number.isFinite(item.lastModified)&&item.lastModified>=0&&Number.isFinite(item.updatedAt)&&item.updatedAt>0;}
  function validDiagnosticHealth(value){if(!value||Array.isArray(value)||typeof value!=='object')return false;return['lastSuccess','lastFailure','retryAt','dropped'].every(function(key){return value[key]==null||Number.isFinite(value[key])&&value[key]>=0;})&&(value.error==null||typeof value.error==='string');}

  function loadDeviceId() {
    var value=storageRead('beanhouse:courier-device-id','device identity');
    if(value)return value;
    value=randomId();storageWrite('beanhouse:courier-device-id',value,'device identity');return value;
  }

  function storageRead(key,feature) {
    try{var value=localStorage.getItem(key);if(diagnosticHealth.persistenceFailures&&diagnosticHealth.persistenceFailures[feature+' read'])delete diagnosticHealth.persistenceFailures[feature+' read'];return value;}
    catch(error){storageUnreadKeys[key]=true;if(!diagnosticHealth.persistenceFailures)diagnosticHealth.persistenceFailures={};diagnosticHealth.persistenceFailures[feature+' read']={time:new Date().toISOString(),message:error&&error.message||'Local storage read unavailable'};renderDiagnosticHealth();return null;}
  }

  function storageJson(key,fallback,feature,valid) {
    var raw=storageRead(key,feature);if(raw==null||raw==='')return fallback;
    try{var value=JSON.parse(raw);if(valid&&!valid(value))throw new Error('Unexpected stored value shape');return value;}
    catch(error){if(!diagnosticHealth.recoveryNotices)diagnosticHealth.recoveryNotices=[];diagnosticHealth.recoveryNotices.push({feature:feature,time:new Date().toISOString(),message:error.message});storageWrite(key,JSON.stringify(fallback),feature);return fallback;}
  }

  function noteStorageRecovery(feature,message) {
    if(!diagnosticHealth.recoveryNotices)diagnosticHealth.recoveryNotices=[];
    diagnosticHealth.recoveryNotices.push({feature:feature,time:new Date().toISOString(),message:message});
  }

  function storageJsonArray(key,feature,validItem,limit,keepNewestTail) {
    var raw=storageRead(key,feature);if(raw==null||raw==='')return[];
    try{
      var value=JSON.parse(raw);if(!Array.isArray(value))throw new Error('Expected a stored list');
      var valid=value.filter(validItem),invalid=value.length-valid.length,bounded=keepNewestTail?valid.slice(Math.max(0,valid.length-limit)):valid.slice(0,limit);
      if(invalid)noteStorageRecovery(feature,'Preserved '+bounded.length+' valid records and removed '+invalid+' malformed '+(invalid===1?'record':'records'));
      if(invalid||bounded.length!==value.length)storageWrite(key,JSON.stringify(bounded),feature);
      return bounded;
    }catch(error){noteStorageRecovery(feature,error.message);storageWrite(key,'[]',feature);return[];}
  }

  function storageJsonMap(key,feature,validItem) {
    var raw=storageRead(key,feature);if(raw==null||raw==='')return{};
    try{
      var value=JSON.parse(raw);if(!value||Array.isArray(value)||typeof value!=='object')throw new Error('Expected a stored record map');
      var result={},invalid=0;Object.keys(value).forEach(function(entryKey){if(validItem(value[entryKey],entryKey))result[entryKey]=value[entryKey];else invalid++;});
      if(invalid){noteStorageRecovery(feature,'Preserved '+Object.keys(result).length+' valid records and removed '+invalid+' malformed '+(invalid===1?'record':'records'));storageWrite(key,JSON.stringify(result),feature);}
      return result;
    }catch(error){noteStorageRecovery(feature,error.message);storageWrite(key,'{}',feature);return{};}
  }

  function storageWrite(key,value,feature) {
    if(storageUnreadKeys[key]){
      if(!diagnosticHealth.persistenceFailures)diagnosticHealth.persistenceFailures={};
      diagnosticHealth.persistenceFailures[feature+' write']={time:new Date().toISOString(),message:'Write withheld because existing local data could not be read safely'};
      renderDiagnosticHealth();return false;
    }
    try {
      localStorage.setItem(key,value);
      if(diagnosticHealth.persistenceFailures&&diagnosticHealth.persistenceFailures[feature]){delete diagnosticHealth.persistenceFailures[feature];renderDiagnosticHealth();}
      return true;
    } catch(error) {
      if(!diagnosticHealth.persistenceFailures)diagnosticHealth.persistenceFailures={};
      diagnosticHealth.persistenceFailures[feature]={time:new Date().toISOString(),message:error&&error.message||'Local storage unavailable'};
      renderDiagnosticHealth();return false;
    }
  }

  function fetchDeadline(milliseconds) {
    var scale=Number(window.__BEANHOUSE_TIMEOUT_SCALE__);return Math.max(25,Math.round(milliseconds*(Number.isFinite(scale)&&scale>0?scale:1)));
  }

  function promiseWithDeadline(promise,milliseconds,message) {
    return new Promise(function(resolve,reject){var settled=false,timer=setTimeout(function(){if(settled)return;settled=true;var error=new Error(message||'Operation timed out. Try again.');error.code='OPERATION_TIMEOUT';reject(error);},fetchDeadline(milliseconds));Promise.resolve(promise).then(function(value){if(settled)return;settled=true;clearTimeout(timer);resolve(value);},function(error){if(settled)return;settled=true;clearTimeout(timer);reject(error);});});
  }

  function fetchWithTimeout(url,options,milliseconds,label) {
    options=Object.assign({},options||{});var controller=typeof AbortController==='function'?new AbortController():null;if(controller)options.signal=controller.signal;
    var timeout=fetchDeadline(milliseconds),timer;
    return new Promise(function(resolve,reject){
      var settled=false;function finish(callback,value){if(settled)return;settled=true;clearTimeout(timer);callback(value);}
      timer=setTimeout(function(){if(controller)controller.abort();var error=new Error((label||'Request')+' timed out. Try again.');error.code='REQUEST_TIMEOUT';finish(reject,error);},timeout);
      Promise.resolve().then(function(){return fetch(url,options);}).then(function(value){finish(resolve,value);},function(error){if(error&&error.name==='AbortError'){var timeoutError=new Error((label||'Request')+' timed out. Try again.');timeoutError.code='REQUEST_TIMEOUT';finish(reject,timeoutError);}else finish(reject,error);});
    });
  }

  function responseTextWithTimeout(response,milliseconds,label) {
    var timeout=fetchDeadline(milliseconds),timer;
    return new Promise(function(resolve,reject){var settled=false;function finish(callback,value){if(settled)return;settled=true;clearTimeout(timer);callback(value);}
      timer=setTimeout(function(){if(response.body&&response.body.cancel)response.body.cancel().catch(function(){});var error=new Error((label||'Response')+' body timed out. Try again.');error.code='RESPONSE_TIMEOUT';finish(reject,error);},timeout);
      Promise.resolve().then(function(){return response.text();}).then(function(value){finish(resolve,value);},function(error){finish(reject,error);});
    });
  }

  function validSourceScan(value) {
    return value==null||!!value&&!Array.isArray(value)&&typeof value==='object'&&['ready','partial'].indexOf(value.status)!==-1&&Number.isSafeInteger(value.files)&&value.files>=0&&Number.isSafeInteger(value.directories)&&value.directories>=0&&Number.isSafeInteger(value.unreadableDirectories||0)&&value.unreadableDirectories>=0&&typeof value.truncated==='boolean'&&!(value.status==='ready'&&(value.truncated||value.unreadableDirectories))&&typeof value.scannedAt==='string'&&!Number.isNaN(Date.parse(value.scannedAt));
  }

  function validSourceRecord(value) {
    return !!value&&!Array.isArray(value)&&typeof value==='object'&&typeof value.id==='string'&&value.id.trim().length>0&&typeof value.name==='string'&&value.name.trim().length>0&&typeof value.path==='string'&&value.path.trim().length>0&&typeof value.available==='boolean'&&validSourceScan(value.lastScan);
  }

  function validSourceResponse(body,kind) {
    if(!body||Array.isArray(body)||typeof body!=='object')return false;
    if(kind==='list')return body.version===1&&Array.isArray(body.sources)&&body.sources.every(validSourceRecord);
    if(kind==='validate')return body.valid===true&&typeof body.path==='string'&&body.path.length>0&&typeof body.realPath==='string'&&body.realPath.length>0;
    if(kind==='source')return validSourceRecord(body.source);
    if(kind==='rescan')return validSourceRecord(body.source)&&body.lastScan!=null&&validSourceScan(body.lastScan);
    if(kind==='remove')return body.removed===true&&typeof body.id==='string'&&body.id.length>0;
    return true;
  }

  function sourceRequest(url, options, responseKind) {
    options = options || {};
    var requestId=randomId(),method=options.method||'GET',started=performance.now();
    options.headers = Object.assign({ 'Content-Type': 'application/json','X-Beam-Request-ID':requestId }, options.headers || {});
    clientLog('source','request_started',{request_id:requestId,method:method,route:url});
    return fetchWithTimeout(url,options,url.indexOf('/rescan')!==-1?120000:20000,'Shared folder request').then(function (response) {
      return responseTextWithTimeout(response,10000,'Shared folder response').then(function (text) {
        var body = {};
        try { body = text ? JSON.parse(text) : {}; }
        catch (error) { throw new Error('Shared folder response was invalid. Try again.'); }
        if (!response.ok) { var responseError=new Error(body.error && body.error.message || 'Shared folder request failed (' + response.status + ')');responseError.httpStatus=response.status;responseError.responseRequestId=response.headers&&response.headers.get&&response.headers.get('X-Beam-Request-ID');throw responseError; }
        if(!validSourceResponse(body,responseKind)){var schemaError=new Error('Shared folder response did not match the expected format. Try again.');schemaError.httpStatus=response.status;schemaError.responseRequestId=response.headers&&response.headers.get&&response.headers.get('X-Beam-Request-ID');throw schemaError;}
        clientLog('source','request_completed',{request_id:requestId,response_request_id:response.headers&&response.headers.get&&response.headers.get('X-Beam-Request-ID'),method:method,route:url,status:response.status,duration_ms:Math.round(performance.now()-started)});
        return body;
      }).catch(function(error){if(error&&error.httpStatus==null)error.httpStatus=response.status;if(error&&!error.responseRequestId&&response.headers&&response.headers.get)error.responseRequestId=response.headers.get('X-Beam-Request-ID');throw error;});
    }).catch(function(error){clientLog('source','request_failed',{request_id:requestId,response_request_id:error&&error.responseRequestId,status:error&&error.httpStatus,method:method,route:url,duration_ms:Math.round(performance.now()-started),error:error&&error.message},'WARN');throw error;});
  }

  function setSourceMessage(message, kind) {
    sourceMessage.textContent = message || '';
    sourceMessage.className = 'source-message' + (kind ? ' ' + kind : '');
  }

  function sourceScanLabel(source) {
    if (source.available === false) return 'Unavailable · reconnect or restore this folder, then rescan';
    if (!source.lastScan) return 'Not scanned yet';
    var scan = source.lastScan;
    return scan.files + (scan.files === 1 ? ' video' : ' videos') + ' · ' + scan.directories + (scan.directories === 1 ? ' folder' : ' folders') + (scan.unreadableDirectories ? ' · ' + scan.unreadableDirectories + (scan.unreadableDirectories === 1 ? ' folder skipped' : ' folders skipped') : '') + (scan.truncated ? ' · partial scan' : '') + ' · scanned ' + new Date(scan.scannedAt).toLocaleString();
  }

  function sourceScanSummary(scan) {
    var summary=(scan.status==='partial'||scan.truncated?'Partial scan':'Scan complete')+': '+scan.files+(scan.files===1?' video found':' videos found');
    if(scan.unreadableDirectories)summary+=' · '+scan.unreadableDirectories+(scan.unreadableDirectories===1?' folder skipped':' folders skipped');
    if(scan.truncated)summary+=' · stopped at the 50,000-item safety limit';
    return summary+'.';
  }

  function sourceAction(label, action, id, className) {
    var button = document.createElement('button');
    button.type = 'button'; button.textContent = label; button.dataset.sourceAction = action; button.dataset.sourceId = id;
    if (className) button.className = className;
    return button;
  }

  function renderSources() {
    var focused=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('[data-source-action]');
    var focusKey=sourceFocusRequest||(focused?{id:focused.dataset.sourceId,action:focused.dataset.sourceAction}:null);
    sourceList.textContent = '';
    sourceEmpty.classList.toggle('hidden', !!sharedSources.length);
    var sourceAdminBusy=sourceValidationPending||sourceAddPending||sourcePendingIds.size>0;
    sourceList.setAttribute('aria-busy',String(sourceAdminBusy));
    sharedSources.forEach(function (source) {
      var row = document.createElement('div'); row.className = 'source-row' + (source.available === false ? ' unavailable' : ''); row.dataset.sourceId = source.id; row.setAttribute('role','listitem');
      if(source.available===false)row.setAttribute('aria-label',source.name+' unavailable');
      var copy = document.createElement('div'); copy.className = 'source-copy';
      var name = document.createElement('strong'); name.textContent = source.name;
      var location = document.createElement('code'); location.textContent = source.path;
      var meta = document.createElement('span'); meta.className = 'source-meta'; meta.textContent = sourceScanLabel(source);
      copy.appendChild(name); copy.appendChild(location); copy.appendChild(meta);
      var actions = document.createElement('div'); actions.className = 'source-actions';
      actions.appendChild(sourceAction('Rename', 'rename', source.id));
      actions.appendChild(sourceAction('Rescan', 'rescan', source.id));
      actions.appendChild(sourceAction('Stop sharing', 'remove', source.id, 'remove-source'));
      if(sourceAdminBusy)Array.prototype.forEach.call(actions.querySelectorAll('button'),function(button){button.disabled=true;});
      if(sourcePendingIds.has(source.id)){row.setAttribute('aria-busy','true');Array.prototype.forEach.call(actions.querySelectorAll('button'),function(button){button.disabled=true;});}
      row.appendChild(copy); row.appendChild(actions); sourceList.appendChild(row);
    });
    if(focusKey){
      var replacement=sourceList.querySelector('[data-source-id="'+CSS.escape(focusKey.id)+'"][data-source-action="'+CSS.escape(focusKey.action)+'"]');
      if(replacement&&!replacement.disabled)replacement.focus({preventScroll:true});
      else if(!sourceFocusRequest&&!sourcePendingIds.size)refreshSourcesButton.focus({preventScroll:true});
    }
  }

  function applySourceAdminBusy() {
    var busy=sourceValidationPending||sourceAddPending||sourcePendingIds.size>0;
    sourceList.setAttribute('aria-busy',String(busy));
    Array.prototype.forEach.call(sourceList.querySelectorAll('button'),function(button){button.disabled=busy;});
    validateSourceButton.disabled=busy;
    addSourceButton.disabled=busy;
  }

  function restoreSourceActionFocus(id, action, request) {
    if(request&&sourceFocusRequest!==request)return false;
    var selector='[data-source-id="'+CSS.escape(id)+'"][data-source-action="'+CSS.escape(action)+'"]';
    var replacement=sourceList.querySelector(selector);
    if(replacement&&replacement.isConnected&&!replacement.disabled)replacement.focus({preventScroll:true});
    else if(!sourcePendingIds.size&&!refreshSourcesButton.disabled)refreshSourcesButton.focus({preventScroll:true});
    var claimed=document.activeElement===replacement||document.activeElement===refreshSourcesButton;
    if(claimed&&(!request||sourceFocusRequest===request))sourceFocusRequest=null;
    return claimed;
  }

  function refreshSources(message) {
    var generation=++sourceLoadGeneration;refreshSourcesButton.disabled = true;
    return sourceRequest('/api/source-roots',{},'list').then(function (body) {
      if(generation!==sourceLoadGeneration)return;
      sharedSources = body.sources; renderSources();
      if (message) setSourceMessage(message, 'success');
    }).catch(function (error) {
      if(generation===sourceLoadGeneration)setSourceMessage(error.message, 'error');
    }).finally(function () { if(generation===sourceLoadGeneration)refreshSourcesButton.disabled = false; });
  }

  function withSourceRowBusy(id, task) {
    if(sourcePendingIds.size)return Promise.reject(new Error('Finish the current shared-folder update before starting another.'));
    sourcePendingIds.add(id);
    var row = sourceList.querySelector('[data-source-id="' + CSS.escape(id) + '"]');
    applySourceAdminBusy();
    if (row) row.setAttribute('aria-busy', 'true');
    return Promise.resolve().then(task).finally(function () { sourcePendingIds.delete(id);if (row) row.removeAttribute('aria-busy');applySourceAdminBusy(); });
  }

  function requestSourceDecision(action, source, count) {
    return new Promise(function (resolve) {
      if (sourceDialog.open||sourceDialogRequest) { resolve(null); return; }
      var returnFocus = document.activeElement;
      var rename = action === 'rename';
      var clearHistory = action === 'clear-history';
      sourceDialogTitle.textContent = rename ? 'Rename shared folder' : clearHistory ? 'Clear recent journeys?' : 'Stop sharing folder?';
      sourceDialogDescription.textContent = rename ? 'Choose the name shown in the BeanHouseTV library.' : clearHistory
        ? 'Remove ' + count + (count === 1 ? ' delivery record' : ' delivery records') + ' from this browser? This cannot be undone.'
        : '“' + source.name + '” will disappear from the TV library. Videos stay on disk and can be shared again later.';
      sourceDialogNameField.classList.toggle('hidden', !rename);
      sourceDialogName.required = rename;
      sourceDialogName.value = rename ? source.name : '';
      sourceDialogConfirm.textContent = rename ? 'Save name' : clearHistory ? 'Clear history' : 'Stop sharing';
      sourceDialogConfirm.classList.toggle('danger', !rename);
      sourceDialog.returnValue = 'cancel';
      sourceDialogRequest={resolve:resolve,returnFocus:returnFocus,rename:rename};
      sourceDialog.showModal();
      setTimeout(function () {
        if (rename) { sourceDialogName.focus(); sourceDialogName.select(); }
        else sourceDialogConfirm.focus();
      }, 0);
    });
  }

  function settleSourceDecision(value) {
    var request=sourceDialogRequest;if(!request)return;
    var result=value==='confirm'?(request.rename?sourceDialogName.value.trim():true):null;
    sourceDialogRequest=null;
    if(sourceDialog.open)sourceDialog.close(value);
    if(request.returnFocus&&request.returnFocus.isConnected&&!request.returnFocus.disabled)request.returnFocus.focus({preventScroll:true});
    request.resolve(result);
  }

  sourceDialogCancel.onclick = function () {
    settleSourceDecision('cancel');
  };
  sourceDialogConfirm.onclick = function (event) {
    if(event)event.preventDefault();
    if(!sourceDialog.open)return;
    if(!sourceDialogNameField.classList.contains('hidden')&&!sourceDialogName.reportValidity())return;
    settleSourceDecision('confirm');
  };
  sourceDialog.addEventListener('cancel',function(event){event.preventDefault();settleSourceDecision('cancel');});
  sourceDialogName.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || !sourceDialog.open || sourceDialogNameField.classList.contains('hidden')) return;
    event.preventDefault();
    if (sourceDialogName.reportValidity()) settleSourceDecision('confirm');
  });

  var SHA256_K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function hashBytes(value) { if (value instanceof Uint8Array) return value; if (value instanceof ArrayBuffer) return new Uint8Array(value); return new Uint8Array(value.buffer,value.byteOffset||0,value.byteLength); }
  function hashRotr(value,bits) { return(value>>>bits)|(value<<(32-bits)); }
  function hashHex32(value) { return('00000000'+(value>>>0).toString(16)).slice(-8); }
  function BrowserSha256(){this.state=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];this.buffer=new Uint8Array(64);this.bufferLength=0;this.totalBytes=0;this.finished=false;}
  BrowserSha256.prototype.block=function(chunk,offset){var words=new Uint32Array(64),index;for(index=0;index<16;index++){var at=offset+index*4;words[index]=((chunk[at]<<24)|(chunk[at+1]<<16)|(chunk[at+2]<<8)|chunk[at+3])>>>0;}for(index=16;index<64;index++){var a=words[index-15],b=words[index-2],s0=hashRotr(a,7)^hashRotr(a,18)^(a>>>3),s1=hashRotr(b,17)^hashRotr(b,19)^(b>>>10);words[index]=(words[index-16]+s0+words[index-7]+s1)>>>0;}var h=this.state,A=h[0],B=h[1],C=h[2],D=h[3],E=h[4],F=h[5],G=h[6],H=h[7];for(index=0;index<64;index++){var big1=hashRotr(E,6)^hashRotr(E,11)^hashRotr(E,25),choose=(E&F)^(~E&G),t1=(H+big1+choose+SHA256_K[index]+words[index])>>>0,big0=hashRotr(A,2)^hashRotr(A,13)^hashRotr(A,22),majority=(A&B)^(A&C)^(B&C),t2=(big0+majority)>>>0;H=G;G=F;F=E;E=(D+t1)>>>0;D=C;C=B;B=A;A=(t1+t2)>>>0;}h[0]=(h[0]+A)>>>0;h[1]=(h[1]+B)>>>0;h[2]=(h[2]+C)>>>0;h[3]=(h[3]+D)>>>0;h[4]=(h[4]+E)>>>0;h[5]=(h[5]+F)>>>0;h[6]=(h[6]+G)>>>0;h[7]=(h[7]+H)>>>0;};
  BrowserSha256.prototype.update=function(value){if(this.finished)throw new Error('SHA-256 already finalized');var bytes=hashBytes(value),offset=0;this.totalBytes+=bytes.length;while(offset<bytes.length){var take=Math.min(64-this.bufferLength,bytes.length-offset);this.buffer.set(bytes.subarray(offset,offset+take),this.bufferLength);this.bufferLength+=take;offset+=take;if(this.bufferLength===64){this.block(this.buffer,0);this.bufferLength=0;}}return this;};
  BrowserSha256.prototype.digestHex=function(){if(this.finished)throw new Error('SHA-256 already finalized');var bitLength=this.totalBytes*8,high=Math.floor(bitLength/0x100000000),low=bitLength>>>0,index;this.buffer[this.bufferLength++]=0x80;if(this.bufferLength>56){while(this.bufferLength<64)this.buffer[this.bufferLength++]=0;this.block(this.buffer,0);this.bufferLength=0;}while(this.bufferLength<56)this.buffer[this.bufferLength++]=0;for(index=3;index>=0;index--)this.buffer[this.bufferLength++]=(high>>>(index*8))&255;for(index=3;index>=0;index--)this.buffer[this.bufferLength++]=(low>>>(index*8))&255;this.block(this.buffer,0);this.finished=true;return this.state.map(hashHex32).join('');};

  function utf8Bytes(value) { if (window.TextEncoder) return new TextEncoder().encode(value); var encoded=unescape(encodeURIComponent(value)),bytes=new Uint8Array(encoded.length);for(var i=0;i<encoded.length;i++)bytes[i]=encoded.charCodeAt(i);return bytes; }
  function metadataFingerprint(value) { return new BrowserSha256().update(utf8Bytes([value.name,Number(value.size)||0,Number(value.lastModified)||0,value.type||''].join('\n'))).digestHex(); }
  function sampledFileFingerprint(value) {
    if (fileIdentityCache && fileIdentityCache.has(value)) return fileIdentityCache.get(value);
    var sampleSize=64*1024,size=Number(value.size)||0,starts=[0,Math.max(0,Math.floor(size/2)-Math.floor(sampleSize/2)),Math.max(0,size-sampleSize)];
    var pending=promiseWithDeadline(Promise.all(starts.map(function(start){return value.slice(start,Math.min(size,start+sampleSize)).arrayBuffer();})),15000,'File identity read timed out. Check file access and retry.').then(function(buffers){
      // 'beamtv-sample-v1' is a persisted fingerprint seed (resume/dedupe identity
      // shared with the TV); renaming it would orphan existing fingerprints, so it
      // deliberately keeps the pre-rebrand value.
      var hasher=new BrowserSha256().update(utf8Bytes(['beamtv-sample-v1',value.name,size,Number(value.lastModified)||0,value.type||'',starts.join(',')].join('\n')));
      buffers.forEach(function(buffer){hasher.update(buffer);});return hasher.digestHex();
    });
    if(fileIdentityCache){fileIdentityCache.set(value,pending);pending.catch(function(){if(fileIdentityCache.get(value)===pending)fileIdentityCache.delete(value);});}return pending;
  }
  function fileFingerprint(value,item) { return item&&item.contentFingerprint||metadataFingerprint(value); }
  function compactDirectPending(){
    var cutoff=Date.now()-7*24*60*60*1000,changed=false;
    Object.keys(directPending).sort(function(left,right){return Number(directPending[right].updatedAt||0)-Number(directPending[left].updatedAt||0);}).forEach(function(key,index){if(Number(directPending[key].updatedAt||0)<cutoff||index>=100){delete directPending[key];changed=true;}});
    return changed;
  }
  function persistDirectPending(){compactDirectPending();storageWrite('beanhouse:courier-direct-pending',JSON.stringify(directPending),'resume checkpoints');}
  function pendingForFile(item){var value=item.file,fingerprint=fileFingerprint(value,item),legacyFingerprint=metadataFingerprint(value),pending=directPending[fingerprint]||directPending[legacyFingerprint];if(pending&&legacyFingerprint!==fingerprint&&directPending[legacyFingerprint]){delete directPending[legacyFingerprint];pending.fingerprint=fingerprint;directPending[fingerprint]=pending;persistDirectPending();}if(!pending){pending={transferId:newTransferId(),fingerprint:fingerprint,name:value.name,size:value.size,lastModified:value.lastModified||0,updatedAt:Date.now()};directPending[fingerprint]=pending;persistDirectPending();}return pending;}
  function clearDirectPending(fingerprint){if(!fingerprint)return;delete directPending[fingerprint];persistDirectPending();}
  function beginAttempt(item,id) {
    activeAttempt={generation:++transferAttemptGeneration,attemptId:randomId(),transferId:String(id||''),queueItemId:item.id,terminal:false,lastReceived:0,protocolStarted:false,routeGeneration:routeGeneration};
    return activeAttempt;
  }
  function messageAttempt(message,allowedStates) {
    var attempt=activeAttempt;if(!attempt||attempt.terminal)return null;
    if(message&&message.transferId&&String(message.transferId)!==attempt.transferId)return null;
    if(message&&message.attemptId&&String(message.attemptId)!==attempt.attemptId)return null;
    if(allowedStates&&allowedStates.indexOf(transferState)===-1)return null;
    return attempt;
  }
  function takeTerminalAttempt(message,allowedStates) {
    var attempt=messageAttempt(message,allowedStates);if(!attempt)return null;attempt.terminal=true;activeAttempt=null;streamGeneration++;clearTimeout(nativeControlTimer);nativeControlPending='';return attempt;
  }
  function dataChannelChunkSize(peer){
    var preferred=128*1024,fallback=16*1024;
    if(!peer||!peer.sctp)return fallback;
    var negotiated=Number(peer.sctp.maxMessageSize);
    if(negotiated===0)return preferred;
    if(!Number.isFinite(negotiated)||negotiated<1)return fallback;
    return Math.max(1,Math.min(preferred,Math.floor(negotiated*.75)));
  }

  function clientLog(component, event, details, level, operation, message) {
    details = details || {};
    var item = browserLogger.log({
      severity: level || 'INFO', component: component, route: details.route || location.pathname,
      operation: operation || event, event: event, request_id: details.request_id,
      correlation_id: transferId, details: details,
      error: details.error || (level === 'ERROR' ? (details.reason || message) : undefined)
    });
    if (!item) return { event_id: 'suppressed' };
    item.event_id=randomId();item.time=item.timestamp;item.level=item.severity;
    item.monotonic_ms=Math.round(performance.now());item.session_id=sessionId;item.device_id=deviceId;
    item.app_version=appVersion;item.message=message==null?undefined:StructuredLog.sanitize(message,'message');item.transfer_id=item.correlation_id;
    item.visibility=document.visibilityState;item.online=navigator.onLine;
    clientEvents.push(item);
    if (clientEvents.length > 1000) { var dropped = clientEvents.length - 1000; clientEvents.splice(0, dropped); diagnosticHealth.dropped += dropped; persistDiagnosticHealth(); }
    storageWrite('beanhouse:courier-diagnostics', JSON.stringify(clientEvents), 'browser diagnostics');
    if (item.level === 'ERROR') scheduleDiagnosticFlush(0);
    return item;
  }

  // DEBUG-gated exhaustive logging (debug-logging-gated): per-frame telemetry
  // and tick chatter only logs when localStorage beanhouse:courier-debug=on,
  // so a normal session stays quiet at INFO and above.
  var debugLoggingEnabled = storageRead('beanhouse:courier-debug', 'debug logging flag') === 'on';
  function debugLog(component, event, details) { if (!debugLoggingEnabled) return null; return clientLog(component, event, details, 'DEBUG'); }
  // TV app-control mirror bookkeeping: hello + per-channel telemetry seq
  // high-water marks, reset per TV boot session, so "why is the mirror not
  // syncing" (no hello? seq gap? session restart?) reads straight off the log.
  var tvAppHello = null;
  var tvTelemetryWatch = { seq: {}, session: '', frames: 0, noHelloWarned: false, gapWarned: {} };
  function noteAppHello(msg) {
    tvAppHello = { session: String(msg.session || ''), version: msg.app && msg.app.version ? String(msg.app.version) : '', protocol: msg.protocol && msg.protocol.version };
    tvTelemetryWatch = { seq: {}, session: tvAppHello.session, frames: 0, noHelloWarned: false, gapWarned: {} };
    clientLog('appcontrol', 'app_hello_received', { app_session: tvAppHello.session || undefined, legacy_no_session: !msg.session, app_version: tvAppHello.version, protocol_version: tvAppHello.protocol });
  }
  function noteAppTelemetry(msg) {
    var channel = String(msg.channel || ''), seq = Number(msg.seq) || 0, session = String(msg.session || '');
    tvTelemetryWatch.frames++;
    if (session !== tvTelemetryWatch.session) {
      clientLog('appcontrol', 'telemetry_session_changed', { previous_session: tvTelemetryWatch.session || undefined, app_session: session || undefined });
      tvTelemetryWatch.session = session; tvTelemetryWatch.seq = {}; tvTelemetryWatch.gapWarned = {};
    }
    var last = tvTelemetryWatch.seq[channel] || 0;
    if (seq > 0 && last > 0 && seq !== last + 1 && !tvTelemetryWatch.gapWarned[channel]) {
      tvTelemetryWatch.gapWarned[channel] = true;
      clientLog('appcontrol', 'telemetry_seq_gap', { channel: channel, seq: seq, last_seq: last, missed: seq - last - 1, app_session: session || undefined }, 'WARN');
    }
    if (seq > last) tvTelemetryWatch.seq[channel] = seq;
    if (!tvAppHello && !tvTelemetryWatch.noHelloWarned && tvTelemetryWatch.frames >= 5) {
      tvTelemetryWatch.noHelloWarned = true;
      clientLog('appcontrol', 'telemetry_without_hello', { frames: tvTelemetryWatch.frames, app_session: session || undefined, hint: 'TV emits telemetry but never sent app-hello; likely a legacy widget' }, 'WARN');
    }
    debugLog('appcontrol', 'app_telemetry_received', { channel: channel, seq: seq, app_session: session || undefined });
  }

  function persistDiagnosticHealth() {
    var durableHealth=Object.assign({},diagnosticHealth);delete durableHealth.persistenceFailures;delete durableHealth.recoveryNotices;
    storageWrite('beanhouse:courier-diagnostics-health', JSON.stringify(durableHealth), 'diagnostic health');
    renderDiagnosticHealth();
  }

  function renderDiagnosticHealth() {
    if (!diagnosticHealthElement) return;
    var queued = clientEvents.length-BatchPolicy.diagnosticPendingStart(clientEvents,diagnosticLastUploaded), now = Date.now(), label;
    if (diagnosticHealth.retryAt > now) label = 'Diagnostics retry in ' + Math.ceil((diagnosticHealth.retryAt - now) / 1000) + 's';
    else if (diagnosticHealth.lastFailure > diagnosticHealth.lastSuccess) label = 'Diagnostics waiting to retry';
    else if (diagnosticHealth.lastSuccess) label = 'Diagnostics synced ' + new Date(diagnosticHealth.lastSuccess).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    else label = 'Diagnostics pending';
    var persistenceFailures=Object.keys(diagnosticHealth.persistenceFailures||{});
    var recoveries=(diagnosticHealth.recoveryNotices||[]).map(function(item){return item.feature;});
    diagnosticHealthElement.lastChild.textContent = label + ' · ' + queued + ' queued' + (diagnosticHealth.dropped ? ' · ' + diagnosticHealth.dropped + ' dropped' : '')+(persistenceFailures.length?' · local retention unavailable':'')+(recoveries.length?' · local data recovered':'');
    diagnosticHealthElement.title = [diagnosticHealth.error,persistenceFailures.length?'Local persistence unavailable for: '+persistenceFailures.join(', '):'',recoveries.length?'Reset malformed local data: '+recoveries.join(', '):''].filter(Boolean).join(' · ') || 'Diagnostic collector status';
  }

  function scheduleDiagnosticFlush(delay) {
    if(diagnosticFlushActive&&delay===0){diagnosticFlushImmediateAfterActive=true;return;}
    clearTimeout(diagnosticFlushTimer);
    diagnosticFlushTimer = setTimeout(flushDiagnostics, typeof delay === 'number' ? delay : 15000);
  }

  function flushDiagnostics() {
    if (diagnosticFlushActive || !window.fetch || !navigator.onLine || !clientEvents.length) { scheduleDiagnosticFlush(15000); return; }
    if (!BatchPolicy.hasPendingDiagnostics(clientEvents,diagnosticLastUploaded)) { scheduleDiagnosticFlush(15000); return; }
    var requestId=randomId();
    clientLog('diagnostics','upload_started',{request_id:requestId,route:'/api/logs',pending_count:clientEvents.length-BatchPolicy.diagnosticPendingStart(clientEvents,diagnosticLastUploaded)});
    var start = BatchPolicy.diagnosticPendingStart(clientEvents,diagnosticLastUploaded);
    var batch = clientEvents.slice(start, start + 100);
    if (!batch.length) { scheduleDiagnosticFlush(15000); return; }
    diagnosticFlushActive = true;
    var last = batch[batch.length - 1].event_id;
    fetchWithTimeout('/api/logs', { method: 'POST', headers: { 'Content-Type': 'application/json','X-Beam-Request-ID':requestId }, body: JSON.stringify({ deviceId: deviceId, sessionId: sessionId, batchId: randomId(), requestId:requestId, events: batch }) },10000,'Diagnostic upload')
      .then(function (response) { if (!response.ok) throw new Error('Collector returned ' + response.status); diagnosticLastUploaded = last; diagnosticHealth.lastSuccess = Date.now(); diagnosticHealth.retryAt = 0; diagnosticHealth.error = ''; storageWrite('beanhouse:courier-diagnostics-uploaded', last, 'diagnostic upload cursor');persistDiagnosticHealth(); })
      .catch(function (error) { diagnosticHealth.lastFailure = Date.now(); diagnosticHealth.retryAt = Date.now() + 15000; diagnosticHealth.error = error && error.message || 'Collector unavailable'; persistDiagnosticHealth(); })
      .finally(function () { diagnosticFlushActive = false;var immediate=diagnosticFlushImmediateAfterActive;diagnosticFlushImmediateAfterActive=false;scheduleDiagnosticFlush(immediate?0:15000); });
  }

  function isTransferActive() {
    return ['preparing', 'transferring', 'paused', 'stalled', 'verifying', 'canceling'].indexOf(transferState) !== -1;
  }

  function setMessage(value, error) {
    pairMessage.textContent = value || '';
    pairMessage.classList.toggle('error', !!error);
  }

  function setQueueMessage(value, error) {
    queueMessage.textContent = value || '';
    queueMessage.classList.toggle('error', !!error);
  }

  function renderConnection() {
    connected = connectionState === 'connected';
    connection.className = 'badge ' + connectionState;
    connection.querySelector('span').textContent = connected
      ? 'Connected to BeanHouseTV'
      : connectionState === 'idle'
        ? 'Not connected'
        : connectionState === 'negotiating'
          ? 'Opening the house route'
          : 'Looking for BeanHouseTV';

    if (connected) {
      pairButton.textContent = isTransferActive() ? 'Route held for active delivery' : 'Disconnect House Courier';
      pairButton.disabled = isTransferActive();
    } else if (wantsConnection) {
      pairButton.textContent = isTransferActive() ? 'Route held for active delivery' : 'Stop looking';
      pairButton.disabled = isTransferActive();
    } else {
      pairButton.textContent = 'Connect House Courier';
      pairButton.disabled = false;
    }
    renderControls();
  }

  function setConnectionState(value) {
    if (connectionState !== value) clientLog('connection', 'state_changed', { from: connectionState, to: value });
    connectionState = value;
    renderConnection();
  }

  function renderControls() {
    var active = isTransferActive();
    var transportReady = !!(
      (nativeOffer && ws && ws.readyState === WebSocket.OPEN) ||
      (channel && channel.readyState === 'open')
    );
    var ready = connected && BatchPolicy.canStartTransfer(currentItem()) && !active && !beginPending && transportReady;

    fileCard.classList.toggle('disabled', active);
    fileCard.setAttribute('aria-disabled', String(active));
    sendCard.classList.toggle('disabled', !connected || !file);
    sendCard.classList.toggle('busy', active);
    sendCard.setAttribute('aria-busy', String(active));
    fileInput.disabled = active;
    clearButton.disabled = active || !staged.length;
    drop.setAttribute('aria-disabled', String(active));
    sendButton.disabled = !ready;
    pauseButton.classList.toggle('hidden', !active || transferState === 'canceling' || transferState === 'verifying');
    pauseButton.disabled = transferState === 'canceling' || !!nativeControlPending;
    pauseButton.textContent = transferState === 'paused' ? 'Resume delivery' : 'Pause delivery';
    cancelButton.classList.toggle('hidden', !active);
    cancelButton.disabled = transferState === 'canceling';
    stopAutoButton.classList.toggle('hidden', !autoAdvanceDeadline);

    if (active) sendButton.textContent = transferState === 'verifying' ? 'Checking delivery…' : 'Courier en route…';
    else if (transferState === 'complete') sendButton.textContent = staged.length ? 'Send next video' : 'Choose another video';
    else if (transferState === 'error' || transferState === 'canceled') sendButton.textContent = 'Retry delivery';
    else sendButton.textContent = staged.length > 1 ? 'Send first of ' + staged.length : 'Send to BeanHouseTV';
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
    return (bytes / 1073741824).toFixed(2) + ' GB';
  }

  function formatDuration(seconds) {
    var value = Math.max(0, Math.ceil(seconds || 0));
    if (value < 60) return value + 's';
    var minutes = Math.floor(value / 60);
    var remainder = value % 60;
    return minutes + 'm ' + String(remainder).padStart(2, '0') + 's';
  }

  function clockLabel(value) {
    try { return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (ignored) { return new Date(value).toLocaleString(); }
  }

  function mediaType(item) {
    if (item.file.type) return item.file.type;
    var ext = (item.name.split('.').pop() || '').toLowerCase();
    return { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm', ts: 'video/mp2t', m2ts: 'video/mp2t' }[ext] || '';
  }

  function saveHistory() {
    history = history.slice(0, 50);
    return storageWrite('beanhouse:courier-history', JSON.stringify(history), 'transfer history');
  }

  function renderHistory() {
    historyElement.textContent = '';
    historyEmpty.classList.toggle('hidden', !!history.length);
    clearHistoryButton.disabled = !history.length;
    history.forEach(function (entry) {
      var row = document.createElement('li');
      row.className = 'history-item';
      var copy = document.createElement('div');
      var name = document.createElement('strong');
      name.textContent = entry.name;
      var meta = document.createElement('span');
      meta.textContent = formatSize(entry.size) + ' · ' + clockLabel(entry.finishedAt) + (entry.elapsedMs ? ' · ' + formatDuration(entry.elapsedMs/1000) : '') + (entry.transport ? ' · ' + entry.transport : '') + (entry.message ? ' · ' + entry.message : '');
      copy.append(name, meta);
      var state = document.createElement('b');
      state.className = 'history-state ' + entry.state;
      state.textContent = entry.state === 'complete' ? 'Delivered' : entry.state;
      row.append(copy, state);
      historyElement.appendChild(row);
    });
  }

  function recordHistory(state, message, queueItemId, completedTransferId) {
    var item = staged.find(function (candidate) { return candidate.id === (queueItemId||activeQueueId); });
    if (!item || item.historyRecorded) return;
    item.historyRecorded = true;
    history.unshift({ id: randomId(), transferId: completedTransferId||transferId, name: item.name, size: item.size, state: state, message: message || '', finishedAt: new Date().toISOString(), elapsedMs: transferStartedAt ? Date.now() - transferStartedAt : 0, transport: nativeOffer ? 'Android HTTP' : 'Browser direct' });
    var persisted=saveHistory();
    historyMessage.textContent = persisted ? '' : 'This journey is shown for this session, but could not be saved locally.';
    historyMessage.className = 'history-message'+(persisted?'':' error');
    renderHistory();
    clientLog('history', 'terminal_recorded', { state: state, file_name: item.name, size: item.size, elapsed_ms: transferStartedAt ? Date.now() - transferStartedAt : 0, persisted: persisted });
  }

  function currentItem() {
    return BatchPolicy.next(staged, activeQueueId);
  }

  function syncCurrentFile() {
    var item = currentItem();
    activeQueueId = item ? item.id : null;
    file = item ? item.file : null;
    if (!file) nativeOffer = null;
  }

  function preflightText(item) {
    if (item.identityError) return 'File could not be read · reselect it or check file access';
    if (item.duplicateOf) return 'Possible duplicate of “' + item.duplicateOf + '” · both remain queued';
    if (item.preflight === 'checking') return 'Browser is inspecting playback…';
    if (item.preflight === 'ready') return 'Preview ready · final codec check happens on TV';
    if (item.preflight === 'warning') return 'Preview unavailable here · BeanHouseTV may still support it';
    return 'Waiting for browser inspection…';
  }

  function deliveryStateText(item) {
    return {
      queued: 'Queued', active: 'Delivering', paused: 'Paused', reconnecting: 'Reconnecting',
      error: 'Needs retry', canceled: 'Canceled', skipped: 'Skipped'
    }[item.deliveryState || 'queued'] || 'Queued';
  }

  function createQueueRow(item) {
    var row=document.createElement('article');row.className='queue-item';row.dataset.queueId=item.id;row.setAttribute('role','listitem');
    var thumb=document.createElement('div');thumb.className='queue-thumb';thumb.dataset.queuePart='thumb';
    var copy=document.createElement('div');copy.className='queue-copy';
    var name=document.createElement('strong');name.dataset.queuePart='name';
    var meta=document.createElement('span');meta.dataset.queuePart='meta';
    var preflight=document.createElement('span');preflight.dataset.queuePart='preflight';
    var delivery=document.createElement('span');delivery.dataset.queuePart='delivery';
    copy.append(name,meta,preflight,delivery);
    var actions=document.createElement('div');actions.className='queue-actions';actions.dataset.queuePart='actions';
    row.append(thumb,copy,actions);return row;
  }

  function renderQueue() {
    syncCurrentFile();
    selection.classList.toggle('hidden', !staged.length);
    queueElement.classList.toggle('hidden', !staged.length);
    $('filename').textContent = staged.length ? staged.length + (staged.length === 1 ? ' video staged' : ' videos staged') : 'No videos staged';
    $('filesize').textContent = staged.length ? formatSize(staged.reduce(function (sum, item) { return sum + item.size; }, 0)) + ' total' : '';
    if(queueHelp)queueHelp.textContent='Stage up to 50 files · '+Math.max(0,50-staged.length)+' slots available · nothing is uploaded to the cloud';
    var scrollTop=queueElement.scrollTop,focused=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('[data-queue-action]');
    var focusKey=focused?{id:focused.dataset.queueId,action:focused.dataset.queueAction}:null;
    var existing={};Array.prototype.forEach.call(queueElement.querySelectorAll('.queue-item'),function(row){existing[row.dataset.queueId]=row;});
    staged.forEach(function (item, index) {
      var row=existing[item.id]||createQueueRow(item);delete existing[item.id];
      row.className = 'queue-item' + (item.id === activeQueueId ? ' current' : '');
      row.dataset.queueId = item.id;
      if (item.id === activeQueueId) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
      row.setAttribute('aria-label', (index + 1) + ' of ' + staged.length + ': ' + item.name);
      var thumb=row.querySelector('[data-queue-part="thumb"]');
      if(item.thumbnail){var image=thumb.querySelector('img');if(!image){thumb.textContent='';image=document.createElement('img');image.alt='';thumb.appendChild(image);}if(image.src!==item.thumbnail)image.src=item.thumbnail;}
      else{var fallback=thumb.querySelector('span');if(!fallback){thumb.textContent='';fallback=document.createElement('span');thumb.appendChild(fallback);}fallback.textContent=item.preflight==='checking'?'…':'▶';}
      var name=row.querySelector('[data-queue-part="name"]');name.textContent=item.name;
      var meta=row.querySelector('[data-queue-part="meta"]');
      var facts = [formatSize(item.size)];
      if (item.duration) facts.push(formatDuration(item.duration));
      if (item.width && item.height) facts.push(item.width + '×' + item.height);
      meta.textContent = facts.join(' · ');
      var preflight=row.querySelector('[data-queue-part="preflight"]');preflight.className='preflight '+(item.preflight||'checking');preflight.textContent=preflightText(item);preflight.title=item.preflightReason||'';
      var delivery=row.querySelector('[data-queue-part="delivery"]');delivery.className='delivery-state '+(item.deliveryState||'queued');delivery.textContent=deliveryStateText(item);
      var actions=row.querySelector('[data-queue-part="actions"]'),actionButtons={};Array.prototype.forEach.call(actions.querySelectorAll('button'),function(button){actionButtons[button.dataset.queueAction]=button;});
      var state = item.deliveryState || 'queued';
      var specs = [];
      if (state === 'error' || state === 'canceled' || state === 'skipped') specs.push(['retry', '↻', 'Retry']);
      if (state === 'error' || state === 'canceled') specs.push(['skip', '⇥', 'Skip']);
      specs = specs.concat([['up', '↑', 'Move earlier'], ['down', '↓', 'Move later'], ['remove', '×', 'Remove']]);
      specs.forEach(function (spec) {
        var button=actionButtons[spec[0]]||document.createElement('button');delete actionButtons[spec[0]];button.type='button';button.dataset.queueAction=spec[0];button.dataset.queueId=item.id;button.textContent=spec[1];button.title=spec[2]+' '+item.name;button.setAttribute('aria-label',spec[2]+' '+item.name);
        var lockedCurrent = isTransferActive() && item.id === activeQueueId;
        button.disabled = lockedCurrent || (spec[0] === 'retry' && isTransferActive()) || (spec[0] === 'skip' && isTransferActive()) || (spec[0] === 'up' && index === 0) || (spec[0] === 'down' && index === staged.length - 1);
        actions.appendChild(button);
      });
      Object.keys(actionButtons).forEach(function(action){actionButtons[action].remove();});
      queueElement.appendChild(row);
    });
    Object.keys(existing).forEach(function(id){existing[id].remove();});
    queueElement.scrollTop=scrollTop;
    if(focusKey&&!document.activeElement.closest('[data-queue-action]')){
      var escapedId=CSS.escape(focusKey.id),replacement=queueElement.querySelector('[data-queue-id="'+escapedId+'"][data-queue-action="'+focusKey.action+'"]:not(:disabled)')||queueElement.querySelector('[data-queue-id="'+escapedId+'"][data-queue-action]:not(:disabled)')||queueElement.querySelector('[data-queue-action]:not(:disabled)');if(replacement)replacement.focus();else fileInput.focus();
    }
    renderControls();
  }

  function cancelInspection(item) {
    if(!item)return;item.preflightToken=++preflightSequence;if(item.cancelInspection)item.cancelInspection();item.cancelInspection=null;
  }

  function drainPreflightQueue() {
    while(activePreflights<3&&preflightQueue.length){
      var queued=preflightQueue.shift(),item=queued.item,token=queued.token;
      if(item.preflightToken!==token||staged.indexOf(item)===-1)continue;
      activePreflights++;
      performInspection(item,token).catch(function(error){clientLog('media','browser_preflight_failed',{error:error.message},'WARN');}).finally(function(){activePreflights--;drainPreflightQueue();});
    }
  }

  function performInspection(item,token) {
    var cancelIdentity;
    var identity=Promise.race([sampledFileFingerprint(item.file).then(function(fingerprint){return{fingerprint:fingerprint,error:''};}).catch(function(error){clientLog('media','identity_sample_failed',{queue_id:item.id,error:error.message},'WARN');return{fingerprint:'',error:error.message||'File read failed'};}),new Promise(function(resolve){cancelIdentity=function(){resolve({fingerprint:'',error:'',canceled:true});};})]);
    return new Promise(function (resolve) {
        var video = document.createElement('video');
        var url = URL.createObjectURL(item.file);
        var settled = false;
        var timeout = setTimeout(function () { finish(false, 'metadata_timeout'); }, 8000);
        function cleanup() { clearTimeout(timeout); video.removeAttribute('src'); try { video.load(); } catch (ignored) {} URL.revokeObjectURL(url); }
        function finish(ok, reason) {
          if (settled) return;
          settled = true;
          cleanup();
          item.cancelInspection=null;
          identity.then(function(result){
            if(result.canceled||item.preflightToken!==token||staged.indexOf(item)===-1){resolve();return;}
            item.contentFingerprint=result.fingerprint;item.identityError=result.error;
            var duplicate=result.fingerprint&&staged.find(function(candidate){return candidate!==item&&candidate.contentFingerprint===result.fingerprint;});item.duplicateOf=duplicate&&duplicate.name||'';
            item.preflight=result.error?'warning':(ok?'ready':'warning');item.preflightReason=result.error?'file_read_unavailable':reason;if(result.error)item.deliveryState='error';
            clientLog('media','browser_preflight_completed',{queue_id:item.id,file_name:item.name,mime:mediaType(item),outcome:item.preflight,reason:reason,duration:item.duration||0,width:item.width||0,height:item.height||0,can_play:item.canPlay||'',duplicate:!!duplicate});
            renderQueue();
            if(transferState==='complete'&&currentItem()===item)scheduleAutoAdvance();
            resolve();
          });
        }
        item.cancelInspection=function(){if(cancelIdentity)cancelIdentity();finish(false,'canceled');};
        video.muted = true; video.playsInline = true; video.preload = 'metadata';
        item.canPlay = mediaType(item) ? video.canPlayType(mediaType(item)) : '';
        video.onloadedmetadata = function () {
          item.duration = Number.isFinite(video.duration) ? video.duration : 0;
          item.width = video.videoWidth || 0; item.height = video.videoHeight || 0;
          if (!item.width || !item.height) { finish(true, 'metadata_only'); return; }
          video.onloadeddata = function () {
            try {
              var scale = Math.min(1, 320 / item.width, 180 / item.height);
              thumbnailCanvas.width = Math.max(1, Math.round(item.width * scale)); thumbnailCanvas.height = Math.max(1, Math.round(item.height * scale));
              thumbnailCanvas.getContext('2d').drawImage(video, 0, 0, thumbnailCanvas.width, thumbnailCanvas.height);
              item.thumbnail = thumbnailCanvas.toDataURL('image/jpeg', .72);
            } catch (error) { clientLog('media', 'thumbnail_failed', { queue_id: item.id, file_name: item.name, error: error.message }, 'WARN'); }
            finish(true, item.thumbnail ? 'frame_decoded' : 'metadata_only');
          };
          try { video.currentTime = Math.min(1, Math.max(0, item.duration / 10)); } catch (ignored) {}
          video.preload = 'auto';
        };
        video.onerror = function () { finish(false, 'browser_decode_unavailable'); };
        video.src = url; video.load();
      });
  }

  function inspectItem(item) {
    item.preflight='checking';item.preflightToken=++preflightSequence;preflightQueue.push({item:item,token:item.preflightToken});renderQueue();drainPreflightQueue();
  }

  function chooseFiles(files) {
    if (isTransferActive()) return;
    var list = Array.prototype.slice.call(files || []);
    var added = 0,counts={added:0,unsupported:0,empty:0,duplicate:0,capacity:0};
    list.forEach(function (next) {
      if (staged.length >= 50) { counts.capacity++;return; }
      if (!/\.(mp4|mkv|mov|m4v|webm|ts|m2ts)$/i.test(next.name) || !next.size) { counts[next.size?'unsupported':'empty']++;clientLog('selection', 'file_rejected', { file_name: next.name, size: next.size, type: next.type || '', reason: !next.size ? 'empty' : 'unsupported_extension' }, 'WARN'); return; }
      var duplicate = staged.some(function (item) { return item.file === next; });
      if (duplicate) { counts.duplicate++;clientLog('selection', 'duplicate_skipped', { file_name: next.name, size: next.size, reason:'same_file_object' }, 'WARN'); return; }
      var item = { id: randomId(), file: next, name: next.name, size: next.size, type: next.type || '', lastModified: next.lastModified || 0, preflight: 'checking', deliveryState: 'queued', historyRecorded: false };
      staged.push(item); added++;counts.added++;
      clientLog('selection', 'file_staged', { queue_id: item.id, position: staged.length, file_name: item.name, size: item.size, type: item.type });
      inspectItem(item);
    });
    if (!activeQueueId && staged.length) activeQueueId = staged[0].id;
    nativeOffer = null;
    renderQueue();
    setQueueMessage(BatchPolicy.selectionSummary(counts,50-staged.length)+(connected&&added?' · ready in the courier queue':added?' · connect House Courier when the TV is ready':''),!added);
  }

  function newTransferId() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (value) {
      return ('0' + value.toString(16)).slice(-2);
    }).join('');
  }

  function clearTransferTimer() {
    clearTimeout(transferTimer);
    transferTimer = null;
  }

  function clearAutoAdvance(suspend) {
    var restoreFocus=document.activeElement===stopAutoButton;
    clearTimeout(autoAdvanceTimer);
    clearInterval(autoAdvanceTicker);
    autoAdvanceTimer = null;
    autoAdvanceTicker = null;
    autoAdvanceDeadline = 0;
    if (suspend) autoAdvanceSuspended = true;
    renderControls();
    if(restoreFocus)(!sendButton.disabled?sendButton:!fileInput.disabled?fileInput:pairButton).focus();
  }

  function scheduleAutoAdvance() {
    clearAutoAdvance(false);
    syncCurrentFile();
    var nextItem=currentItem();
    if(autoAdvanceEnabled&&!autoAdvanceSuspended&&connected&&nextItem&&!isTransferActive()&&!BatchPolicy.canStartTransfer(nextItem)){
      setQueueMessage(nextItem.identityError?'The next video needs attention before the batch can continue. Choose Retry or Skip.':'The next video is still being inspected. Batch delivery will continue when it is ready.',!!nextItem.identityError);
      return;
    }
    var transportReady = !!((nativeOffer && ws && ws.readyState === WebSocket.OPEN) || (channel && channel.readyState === 'open'));
    if (!BatchPolicy.mayAutoAdvance({ enabled: autoAdvanceEnabled, suspended: autoAdvanceSuspended, visible: !document.hidden, connected: connected, hasNext: BatchPolicy.canStartTransfer(nextItem), transportReady: transportReady, active: isTransferActive() })) return;
    var configuredDelay=Number(window.__BEANHOUSE_AUTO_ADVANCE_DELAY__),autoDelay=Number.isFinite(configuredDelay)&&configuredDelay>=25?configuredDelay:5000;
    var scheduledQueueId=activeQueueId;
    autoAdvanceDeadline = Date.now() + autoDelay;
    function paintCountdown() {
      var seconds = Math.max(1, Math.ceil((autoAdvanceDeadline - Date.now()) / 1000));
      progressLabel.textContent = 'Next delivery starts in ' + seconds + ' second' + (seconds === 1 ? '' : 's') + ' · choose Stop to keep it queued';
      renderControls();
    }
    paintCountdown();
    autoAdvanceTicker = setInterval(paintCountdown, 250);
    autoAdvanceTimer = setTimeout(function () {
      var focusWasStop=document.activeElement===stopAutoButton,current=currentItem(),stillReady=!!((nativeOffer&&ws&&ws.readyState===WebSocket.OPEN)||(channel&&channel.readyState==='open'));
      clearAutoAdvance(false);
      if (!BatchPolicy.mayAutoAdvance({enabled:autoAdvanceEnabled,suspended:autoAdvanceSuspended,visible:!document.hidden,connected:connected,hasNext:BatchPolicy.canStartTransfer(current),transportReady:stillReady,active:isTransferActive(),sameItem:!!current&&current.id===scheduledQueueId})){if(focusWasStop&&sendButton.disabled===false)sendButton.focus();return;}
      resetTransferFeedback();
      beginTransfer();
      if(focusWasStop&&!pauseButton.classList.contains('hidden'))pauseButton.focus();
    }, autoDelay);
    clientLog('batch', 'auto_advance_scheduled', { delay_ms: autoDelay, queue_id: activeQueueId, remaining: staged.length });
  }

  function armTransferTimeout(expectedStates, milliseconds, message) {
    clearTransferTimer();
    var effectiveTimeout=fetchDeadline(milliseconds);
    clientLog('timeout', 'armed', { expected_states: expectedStates, timeout_ms: milliseconds, effective_timeout_ms:effectiveTimeout,current_state: transferState });
    transferTimer = setTimeout(function () {
      if (expectedStates.indexOf(transferState) !== -1) {
        clientLog('timeout', 'fired', { expected_states: expectedStates, timeout_ms: milliseconds, current_state: transferState, idle_ms: lastProgressAt ? Date.now() - lastProgressAt : undefined }, 'ERROR');
        failTransfer(message);
      }
    }, effectiveTimeout);
  }

  function setProgress(percent, label) {
    var pct = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)));
    if(progress.style.width!==pct+'%')progress.style.width = pct + '%';
    if(progressValue.textContent!==pct+'%')progressValue.textContent = pct + '%';
    progressTrack.setAttribute('aria-valuenow', String(pct));
    progressTrack.setAttribute('aria-valuetext',pct+'%'+(label?' · '+label:''));
    if (label) progressLabel.textContent = label;
  }

  function setTransferState(state, label, percent) {
    var changed=transferState!==state;
    if (changed) clientLog('transfer', 'state_changed', { from: transferState, to: state, label: label, percent: percent, elapsed_ms: transferStartedAt ? Date.now() - transferStartedAt : 0 });
    transferState = state;
    progressWrap.classList.remove('hidden');
    progressWrap.dataset.state = state;
    if (typeof percent === 'number') setProgress(percent, label);
    else if (label) progressLabel.textContent = label;
    if(changed&&transferAnnouncement)transferAnnouncement.textContent=label||('Delivery '+state);
    renderQueue();
  }

  function resetTransferFeedback() {
    clearTransferTimer();
    clearAutoAdvance(false);
    cancelRequested = false;
    pauseRequested = false;
    resumeWhenConnected = false;
    activeAttempt = null;
    streamGeneration++;
    clearTimeout(nativeControlTimer);
    nativeControlPending='';
    transferId = null;
    transferState = 'idle';
    progressWrap.classList.add('hidden');
    progressWrap.dataset.state = 'idle';
    setProgress(0, 'Preparing the courier…');
    renderQueue();
  }

  function failTransfer(message, protocolMessage) {
    if (!isTransferActive()) return;
    var attempt=takeTerminalAttempt(protocolMessage||{},['preparing','transferring','paused','stalled','verifying','canceling']);if(!attempt)return;
    clearTransferTimer();
    clearTimeout(routeRecoveryTimer);
    cancelRequested = false;
    pauseRequested = false;
    resumeWhenConnected = false;
    activeQueueId=attempt.queueItemId;
    var item = staged.find(function(candidate){return candidate.id===attempt.queueItemId;});
    if (item) item.deliveryState = 'error';
    recordHistory('error', message || 'Delivery interrupted',attempt.queueItemId,attempt.transferId);
    transferId=null;
    setTransferState('error', message || 'Delivery interrupted. Your video is safe to retry.');
    if(nativeOffer&&!connected){nativeOffer=null;clearAutoAdvance(false);renderControls();}
  }

  function completeTransfer(protocolMessage) {
    var attempt=takeTerminalAttempt(protocolMessage||{},['preparing','transferring','paused','stalled','verifying']);if(!attempt)return false;
    clearTransferTimer();
    clearTimeout(routeRecoveryTimer);
    cancelRequested = false;
    pauseRequested = false;
    resumeWhenConnected = false;
    clearDirectPending(activeFingerprint);
    activeQueueId=attempt.queueItemId;
    recordHistory('complete', 'Delivered to the BeanHouse library',attempt.queueItemId,attempt.transferId);
    setTransferState('complete', 'Delivered to the BeanHouse library', 100);
    staged = staged.filter(function (item) { return item.id !== attempt.queueItemId; });
    activeQueueId = staged.length ? staged[0].id : null;
    nativeOffer = null;
    transferId=null;
    setQueueMessage(staged.length ? staged.length + (staged.length === 1 ? ' video remains in the courier queue.' : ' videos remain in the courier queue.') : 'Delivery queue complete. Stage another movie night whenever you are ready.');
    renderQueue();
    scheduleAutoAdvance();
    return true;
  }

  function finishCanceled(message,protocolMessage) {
    var attempt=takeTerminalAttempt(protocolMessage||{},['preparing','transferring','paused','stalled','verifying','canceling']);if(!attempt)return false;
    clearTransferTimer();
    cancelRequested = false;
    pauseRequested = false;
    resumeWhenConnected = false;
    clearDirectPending(activeFingerprint);
    activeQueueId=attempt.queueItemId;
    var item = staged.find(function(candidate){return candidate.id===attempt.queueItemId;});
    if (item) item.deliveryState = 'canceled';
    recordHistory('canceled', message || 'Delivery canceled',attempt.queueItemId,attempt.transferId);
    transferId=null;
    setTransferState('canceled', message || 'Delivery canceled');
    if(nativeOffer&&!connected){nativeOffer=null;clearAutoAdvance(false);}
    renderQueue();
    return true;
  }

  function choose(next) {
    if (next) chooseFiles([next]);
  }

  function nativeOfferUrl(address,token) {
    var host=String(address==null?'':address).trim(),routeToken=String(token==null?'':token).trim();
    if(!host||!routeToken||/[\/?#@\s]/.test(host))return'';
    var literal=host.charAt(0)==='['&&host.charAt(host.length-1)===']'?host:(host.indexOf(':')!==-1?'['+host+']':host);
    try{var url=new URL('http://'+literal+':8790/');url.pathname='/file/'+encodeURIComponent(routeToken);return url.toString();}catch(ignored){return'';}
  }

  window.beamNativeReady = function (name, size, token, address) {
    if(!connected||!wantsConnection){clientLog('native','offer_ignored',{reason:'not_connected'},'WARN');return;}
    var offerUrl=nativeOfferUrl(address,token);if(!offerUrl){nativeOffer=null;clearAutoAdvance(false);renderControls();clientLog('native','offer_ignored',{reason:'invalid_route'},'WARN');setQueueMessage('The native handoff route was invalid. Reconnect House Courier and try again.',true);return;}
    nativeOffer = {
      name: name,
      size: size,
      token: token,
      url: offerUrl
    };
    if (file) {
      nativeOffer.name = file.name || name;
      nativeOffer.size = file.size || size;
    }
    setQueueMessage('BeanHouseTV is ready for this video.');
    renderControls();
    if(transferState==='complete')scheduleAutoAdvance();
  };

  function closeDirectRoute(reason) {
    clearTimeout(disconnectTimer);
    if (channel) {
      channel.onclose = null;
      channel.onerror = null;
      try { channel.close(); } catch (ignored) {}
    }
    if (pc) {
      pc.onconnectionstatechange = null;
      try { pc.close(); } catch (ignored) {}
    }
    channel = null;
    pc = null;
    pendingRemoteCandidates=[];
    clientLog('datachannel', 'route_closed_locally', { reason: reason || 'reset' });
  }

  function scheduleRouteRecovery(reason, overrideDelay) {
    if (nativeOffer || cancelRequested || pauseRequested || transferState === 'paused' || !isTransferActive() || !wantsConnection) return;
    if (!routeRecoveryStartedAt) routeRecoveryStartedAt = Date.now();
    if (!BatchPolicy.mayRecover(routeRecoveryAttempt, Date.now() - routeRecoveryStartedAt, 6, 60000)) {
      failTransfer('The direct route could not be reopened after several attempts. Retry when the TV is available.');
      return;
    }
    routeRecoveryAttempt++;
    var delay = typeof overrideDelay === 'number' ? overrideDelay : BatchPolicy.reconnectDelay(routeRecoveryAttempt, 750, 10000);
    clearTimeout(routeRecoveryTimer);
    clientLog('reconnect', 'transfer_route_scheduled', { attempt: routeRecoveryAttempt, delay_ms: delay, reason: reason }, 'WARN');
    progressLabel.textContent = 'Reopening the route · attempt ' + routeRecoveryAttempt + ' of 6…';
    routeRecoveryTimer = setTimeout(function () {
      if (pauseRequested || transferState === 'paused' || !isTransferActive()) return;
      if(!navigator.onLine){progressLabel.textContent='Network offline · delivery will resume when this device reconnects';clientLog('reconnect','transfer_route_deferred_offline',{attempt:routeRecoveryAttempt},'WARN');return;}
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        if (wantsConnection) registerSender();
        scheduleRouteRecovery('signaling unavailable');
        return;
      }
      setConnectionState('negotiating');
      startPeer();
      routeRecoveryTimer = setTimeout(function () {
        if (resumeWhenConnected && isTransferActive()) scheduleRouteRecovery('route open timeout');
      }, 8000);
    }, delay);
  }

  function recoverDirectRoute(reason, overrideDelay) {
    if (nativeOffer || cancelRequested || pauseRequested || transferState === 'paused') return;
    if (!isTransferActive()) { setConnectionState(wantsConnection ? 'waiting' : 'idle'); return; }
    streamGeneration++;
    resumeWhenConnected = true;
    var item = currentItem();
    if (item) item.deliveryState = 'reconnecting';
    clearTransferTimer();
    closeDirectRoute('recover: ' + reason);
    setTransferState('stalled', 'The route paused. Reopening from the TV checkpoint…');
    setMessage('The direct route paused. Reopening it…');
    scheduleRouteRecovery(reason, overrideDelay);
  }

  function connectSocket() {
    return new Promise(function (resolve, reject) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }
      if (ws && ws.readyState === WebSocket.CONNECTING) {
        var waitingSocket=ws;var connectDeadline=setTimeout(function(){clearInterval(poll);try{waitingSocket.close();}catch(ignored){}reject(new Error('House Courier connection timed out'));},fetchDeadline(10000));
        var poll = setInterval(function () {
          if (ws.readyState === WebSocket.OPEN) {
            clearInterval(poll);clearTimeout(connectDeadline);
            resolve();
          } else if (ws.readyState > WebSocket.OPEN) {
            clearInterval(poll);clearTimeout(connectDeadline);
            reject(new Error('Could not reach the House Courier service'));
          }
        }, 100);
        return;
      }

      var scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var socket = new WebSocket(scheme + '//' + location.host + '/ws');
      ws = socket;
      socketOpenedAt = Date.now();
      clientLog('websocket', 'connect_requested', { attempt: reconnectAttempt, scheme: scheme, host: location.host });
      var settled = false,opened=false,preOpenFailure=false;
      var connectionDeadline=setTimeout(function(){if(settled)return;settled=true;preOpenFailure=true;clientLog('websocket','connect_timeout',{attempt:reconnectAttempt,timeout_ms:fetchDeadline(10000)},'WARN');reject(new Error('House Courier connection timed out'));try{socket.close();}catch(ignored){}},fetchDeadline(10000));
      socket.onopen = function () {
        if(settled)return;settled = true;opened=true;clearTimeout(connectionDeadline);
        lastInboundAt = Date.now();
        clientLog('websocket', 'opened', { attempt: reconnectAttempt, latency_ms: Date.now() - socketOpenedAt, protocol: socket.protocol || '' });
        resolve();
      };
      socket.onerror = function (event) {
        clientLog('websocket', 'error', { attempt: reconnectAttempt, ready_state: socket.readyState, elapsed_ms: Date.now() - socketOpenedAt, event_type: event && event.type }, 'ERROR');
        if (!settled) {settled=true;preOpenFailure=true;clearTimeout(connectionDeadline);reject(new Error('Could not reach the House Courier service'));}
      };
      socket.onclose = function (event) {
        if (socket !== ws) return;
        clearTimeout(connectionDeadline);
        if(!isTransferActive()){nativeOffer=null;clearAutoAdvance(false);}
        clientLog('websocket', 'closed', { code: event && event.code, reason: event && event.reason, clean: event && event.wasClean, elapsed_ms: socketOpenedAt ? Date.now() - socketOpenedAt : 0, wanted: wantsConnection, tv_hello_seen: !!tvAppHello });
        tvAppHello = null;
        tvTelemetryWatch = { seq: {}, session: '', frames: 0, noHelloWarned: false, gapWarned: {} };
        setConnectionState(wantsConnection ? (navigator.onLine?'connecting':'waiting') : 'idle');
        if (!window.BeamNative && isTransferActive()) recoverDirectRoute('signaling socket closed');
        if (event && event.code === 4001) {
          wantsConnection = false;
          setConnectionState('idle');
          setMessage('Another House Courier window took over this route.', true);
          return;
        }
        if(!settled){settled=true;preOpenFailure=true;reject(new Error('House Courier closed before connecting'));}
        if(preOpenFailure||!opened)return;
        // H2: reconnect even while hidden — the control center stays live in the
        // background (browser timer throttling only slows the retry cadence).
        if (wantsConnection && navigator.onLine && !isTransferActive()) {
          setMessage('The house route paused. Looking again…');
          clearTimeout(reconnectTimer);
          var delay = BatchPolicy.reconnectDelay(reconnectAttempt + 1, 750, 10000);
          clientLog('reconnect', 'scheduled', { attempt: reconnectAttempt + 1, delay_ms: delay, reason: 'socket_closed' }, 'WARN');
          reconnectTimer = setTimeout(registerSender, delay);
        } else if(wantsConnection&&!navigator.onLine&&!isTransferActive()){
          setMessage('This device is offline. House Courier will reconnect when the network returns.',true);
        } else if (!document.hidden && !isTransferActive()) {
          setMessage('House Courier is resting.');
        }
      };
      socket.onmessage = function(event){
        if(socket!==ws){clientLog('websocket','message_ignored',{reason:'stale_socket'},'WARN');return;}
        onSignal(event);
      };
    });
  }

  function registerSender() {
    if (!wantsConnection||registrationPending) return;
    if(!navigator.onLine){setConnectionState('waiting');setMessage('This device is offline. House Courier will reconnect when the network returns.',true);clientLog('reconnect','deferred_offline',{active_transfer:isTransferActive()},'WARN');return;}
    registrationPending=true;
    reconnectAttempt++;
    clientLog('reconnect', 'attempt_started', { attempt: reconnectAttempt, connection_state: connectionState, online: navigator.onLine });
    setConnectionState('connecting');
    connectSocket().then(function () {
      if (!wantsConnection||!navigator.onLine){if(!navigator.onLine&&ws&&ws.readyState===WebSocket.OPEN)ws.close(1000,'Offline');return;}
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'register', role: 'sender', code: code }));
        clientLog('protocol', 'registration_sent', { role: 'sender', attempt: reconnectAttempt });
        setConnectionState('waiting');
      }
    }).catch(function (error) {
      if (wantsConnection) {
        if(!navigator.onLine){setConnectionState('waiting');setMessage('This device is offline. House Courier will reconnect when the network returns.',true);return;}
        var delay = BatchPolicy.reconnectDelay(reconnectAttempt, 750, 10000);
        clientLog('reconnect', 'attempt_failed', { attempt: reconnectAttempt, error: error && error.message, delay_ms: delay }, 'WARN');
        setMessage('House Courier is unavailable. Looking again…', true);
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(registerSender, delay);
      }
    }).finally(function(){registrationPending=false;});
  }

  function stopConnection() {
    if(isTransferActive()){setMessage('Pause or cancel the active delivery before stopping its route.',true);renderConnection();return;}
    stoppedByUser = true;
    resumeAfterVisibility = false;
    wantsConnection = false;
    clearTimeout(reconnectTimer);
    clearTimeout(disconnectTimer);
    clearTimeout(busyRetryTimer);
    clearTimeout(routeRecoveryTimer);
    closeDirectRoute('connection stopped');
    nativeOffer=null;
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close(1000, 'Canceled by sender');
    clientLog('connection', 'stopped_by_user', { active_transfer: isTransferActive(), websocket_state: ws && ws.readyState });
    setConnectionState('idle');
    setMessage('House Courier stopped looking.');
  }

  function onSignal(event) {
    var msg;
    lastInboundAt = Date.now();      // H1: any inbound frame proves the link is alive
    try { msg = JSON.parse(event.data); } catch (error) { clientLog('protocol', 'message_rejected', { reason: 'invalid_json', bytes: String(event.data || '').length }, 'WARN'); return; }
    if (!isMessageObject(msg)) { clientLog('protocol','message_rejected',{reason:'invalid_shape',bytes:String(event.data||'').length},'WARN');return; }
    // TV app-control frames arrive at ~1 Hz while anything plays: they get the
    // dedicated (and partly DEBUG-gated) mirror bookkeeping below instead of a
    // per-frame INFO entry, so the diagnostic ring is not flooded.
    if (msg.type === 'app-hello') { noteAppHello(msg); return; }
    if (msg.type === 'app-telemetry') { noteAppTelemetry(msg); return; }
    if (msg.type === 'tick') { debugLog('protocol', 'tick_received', {}); return; }
    clientLog('protocol', 'message_received', { type: msg.type, state: msg.state, action: msg.action, has_transfer_id: !!msg.transferId, bytes: String(event.data || '').length });

    if (msg.type === 'registered') {
      reconnectAttempt = 0;
      setConnectionState('waiting');
      setMessage('Waiting for BeanHouseTV…');
    }
    if (msg.type === 'peer-ready') {
      if (window.BeamNative) {
        setConnectionState('connected');
        setMessage(file ? 'BeanHouseTV is home. Your video is ready.' : 'BeanHouseTV is home. Choose a video.');
      } else {
        setConnectionState('negotiating');
        setMessage('BeanHouseTV found. Opening a direct house route…');
        startPeer();
      }
    }
    if (msg.type === 'peer-left') {
      if (tvAppHello) clientLog('appcontrol', 'app_hello_cleared', { reason: 'peer_left', app_session: tvAppHello.session || undefined });
      tvAppHello = null;
      tvTelemetryWatch = { seq: {}, session: '', frames: 0, noHelloWarned: false, gapWarned: {} };
      if(!isTransferActive()){nativeOffer=null;clearAutoAdvance(false);}
      setConnectionState(wantsConnection ? 'waiting' : 'idle');
      setMessage(isTransferActive() && window.BeamNative
        ? 'BeanHouseTV stepped away; the system delivery may still continue.'
        : 'Waiting for BeanHouseTV to come home…');
    }
    if (msg.type === 'error') setMessage(msg.message || 'Connection error', true);
    if (msg.type === 'signal' && !window.BeamNative) {
      if (!isMessageObject(msg.data)) clientLog('protocol','message_rejected',{reason:'invalid_signal_shape'},'WARN');
      else applySignal(msg.data);
    }
    if (msg.type === 'transfer-status') handleTransferStatus(msg);
  }

  function handleReceiverBusy(data) {
    var retrySeconds = Math.max(2, Math.min(30, Number(data && (data.retryAfterSeconds || data.retryAfter)) || 5));
    clearTimeout(busyRetryTimer);
    closeDirectRoute('receiver busy');
    clientLog('webrtc', 'receiver_busy', { retry_seconds: retrySeconds, active_transfer: isTransferActive() }, 'WARN');
    if (isTransferActive()) {
      recoverDirectRoute('receiver busy', retrySeconds * 1000);
      return;
    }
    setConnectionState(wantsConnection ? 'waiting' : 'idle');
    setMessage('BeanHouseTV is busy with another sender. Retrying in ' + retrySeconds + ' seconds…', true);
    busyRetryTimer = setTimeout(function () {
      if (!wantsConnection || stoppedByUser || document.hidden || !navigator.onLine || isTransferActive()) return;
      setConnectionState('negotiating');
      setMessage('BeanHouseTV is available. Reopening the direct route…');
      startPeer();
    }, retrySeconds * 1000);
  }

  function handleTransferStatus(msg) {
    var attempt=messageAttempt(msg);if(!attempt){clientLog('protocol','transfer_status_ignored',{reason:'no_matching_attempt',state:msg.state},'WARN');return;}
    var totalValue=Number(msg.total),receivedValue=Number(msg.received),rateValue=Number(msg.rate);
    var total=Number.isFinite(totalValue)&&totalValue>0?totalValue:(file&&file.size)||0;
    var received=Number.isFinite(receivedValue)&&receivedValue>=0?Math.min(total||receivedValue,receivedValue):0;
    var rate=Number.isFinite(rateValue)&&rateValue>=0?rateValue:0;
    var pct = total ? Math.max(0,Math.min(100, Math.floor(received / total * 100))) : 0;
    var eta = rate && total > received ? (total - received) / rate : 0;
    if(!BatchPolicy.statusAllowed(transferState,msg.state,{correlated:!!msg.attemptId,protocolStarted:attempt.protocolStarted,resumePending:nativeControlPending==='resume'})){clientLog('protocol','transfer_status_ignored',{reason:'invalid_state_transition',state:msg.state,transfer_state:transferState},'WARN');return;}
    var handled=false;
    if (msg.state === 'accepted'&&(transferState==='preparing'||nativeControlPending==='resume')) {
      handled=true;attempt.protocolStarted=true;nativeControlPending='';clearTimeout(nativeControlTimer);
      setTransferState('preparing', 'BeanHouseTV accepted the package…', pct);
      armTransferTimeout(['preparing'], 45000, 'BeanHouseTV did not start the delivery. Check its Transfers panel, then retry.');
    }
    if (msg.state === 'progress'&&['preparing','transferring','paused','stalled'].includes(transferState)) {
      if(!BatchPolicy.monotonicProgress(attempt.lastReceived,received)){clientLog('protocol','transfer_status_ignored',{reason:'progress_regression',received:received,last_received:attempt.lastReceived},'WARN');return;}
      handled=true;attempt.protocolStarted=true;attempt.lastReceived=received;nativeControlPending='';clearTimeout(nativeControlTimer);
      clearTransferTimer();
      lastProgressAt = Date.now();
      clientLog('transfer', 'progress', { received: received, total: total, percent: pct, rate: rate, eta_seconds: eta });
      setTransferState('transferring', formatSize(rate) + '/s' + (eta ? ' · ' + formatDuration(eta) + ' left' : ''), pct);
      armTransferTimeout(['transferring'],60000,'No delivery progress was reported for one minute. Check BeanHouseTV, then retry from its saved checkpoint.');
    }
    if (msg.state === 'paused'&&['preparing','transferring','stalled','paused'].includes(transferState)) {
      handled=true;attempt.protocolStarted=true;nativeControlPending='';clearTimeout(nativeControlTimer);
      clearTransferTimer();
      setTransferState('paused', 'Paused at BeanHouseTV', pct);
    }
    if (msg.state === 'stalled'&&['preparing','transferring','paused','stalled'].includes(transferState)) {
      handled=true;attempt.protocolStarted=true;
      clearTransferTimer();
      setTransferState('stalled', 'Courier waiting · retry on the TV or cancel here', pct);
    }
    if (msg.state === 'complete'&&(msg.attemptId||attempt.protocolStarted)) handled=completeTransfer(msg);
    if (msg.state === 'canceled') handled=finishCanceled(msg.message || 'Delivery canceled',msg);
    if (msg.state === 'error') {failTransfer(msg.message || 'Delivery failed. Check BeanHouseTV, then retry.',msg);handled=!activeAttempt;}
    if(!handled){clientLog('protocol','transfer_status_ignored',{reason:'invalid_state_transition',state:msg.state,transfer_state:transferState},'WARN');return;}
    if ((msg.state === 'complete' || msg.state === 'canceled' || msg.state === 'error') && msg.transferId && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'transfer-ack', transferId: msg.transferId,attemptId:msg.attemptId||attempt.attemptId }));
      clientLog('protocol', 'terminal_ack_sent', { state: msg.state });
    }
  }

  function sendSignal(data,generation) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      var payload=Object.assign({},data,{routeGeneration:generation==null?routeGeneration:generation});
      ws.send(JSON.stringify({ type: 'signal', data: payload }));
      clientLog('webrtc', 'signal_sent', { route_generation:payload.routeGeneration,has_description: !!data.description, description_type: data.description && data.description.type, has_candidate: !!data.candidate });
    }
  }

  function startPeer() {
    clearTimeout(disconnectTimer);
    closeDirectRoute('opening replacement route');
    var currentRouteGeneration=++routeGeneration;
    pendingRemoteCandidates=[];
    pc = new RTCPeerConnection({ iceServers: [] });
    if(activeAttempt)activeAttempt.routeGeneration=currentRouteGeneration;
    peerStartedAt = Date.now();
    clientLog('webrtc', 'peer_created', { ice_servers: 0 });
    var currentPeer = pc;
    currentPeer.onicecandidate = function (event) {
      if (pc !== currentPeer) return;
      if (event.candidate) sendSignal({ candidate: event.candidate },currentRouteGeneration);
      else clientLog('webrtc', 'ice_gathering_completed', { elapsed_ms: Date.now() - peerStartedAt });
    };
    currentPeer.oniceconnectionstatechange = function () { if (pc === currentPeer) clientLog('webrtc', 'ice_state_changed', { state: currentPeer.iceConnectionState, gathering_state: currentPeer.iceGatheringState }); };
    currentPeer.onconnectionstatechange = function () {
      if (pc !== currentPeer) return;
      clientLog('webrtc', 'connection_state_changed', { state: currentPeer.connectionState, ice_state: currentPeer.iceConnectionState, elapsed_ms: Date.now() - peerStartedAt });
      if (currentPeer.connectionState === 'failed' || currentPeer.connectionState === 'closed') {
        clearTimeout(disconnectTimer);
        if (isTransferActive()) recoverDirectRoute('peer connection ' + currentPeer.connectionState);
        else setConnectionState(wantsConnection ? 'waiting' : 'idle');
      } else if (currentPeer.connectionState === 'disconnected') {
        setConnectionState('negotiating');
        setMessage('The direct house route paused. Reopening it…');
        clearTimeout(disconnectTimer);
        disconnectTimer = setTimeout(function () {
          if (pc === currentPeer && currentPeer.connectionState === 'disconnected') {
            clientLog('webrtc', 'disconnect_timeout', { timeout_ms: 5000, ice_state: currentPeer.iceConnectionState }, 'ERROR');
            if (isTransferActive()) recoverDirectRoute('peer disconnected timeout');
            else setConnectionState(wantsConnection ? 'waiting' : 'idle');
          }
        }, 5000);
      } else if (currentPeer.connectionState === 'connected') {
        clearTimeout(disconnectTimer);
      }
    };

    channel = currentPeer.createDataChannel('beanhouse-file', { ordered: true });
    var currentChannel = channel;
    currentChannel.binaryType = 'arraybuffer';
    currentChannel.bufferedAmountLowThreshold = 1024 * 1024;
    currentChannel.onopen = function () {
      if (channel !== currentChannel) return;
      clientLog('datachannel', 'opened', { label: currentChannel.label, ordered: currentChannel.ordered, elapsed_ms: Date.now() - peerStartedAt, max_message_size: currentPeer.sctp && currentPeer.sctp.maxMessageSize });
      clearTimeout(routeRecoveryTimer);
      setConnectionState('connected');
      if (cancelRequested && transferState === 'canceling') {
        resumeWhenConnected = false;
        currentChannel.send(JSON.stringify({ type: 'file-cancel', transferId: transferId,attemptId:activeAttempt&&activeAttempt.attemptId }));
        clientLog('protocol', 'cancel_sent_after_route_restore', { transfer_id: transferId });
      } else if (resumeWhenConnected && isTransferActive()) {
        routeRecoveryAttempt = 0;
        routeRecoveryStartedAt = 0;
        resumeWhenConnected = false;
        var activeItem = currentItem();
        if (activeItem) activeItem.deliveryState = 'active';
        setTransferState('preparing', 'Route restored. Asking the TV for its checkpoint…');
        armTransferTimeout(['preparing'], 45000, 'BeanHouseTV did not confirm its saved checkpoint. Retry the delivery.');
        sendDirectMetadata();
      } else {
        setMessage(file ? ((directPending[fileFingerprint(file,currentItem())]||directPending[metadataFingerprint(file)]) ? 'House route open. Retry delivery to resume from the TV checkpoint.' : 'House route open. Ready to deliver.') : 'House route open. Choose a video.');
        scheduleAutoAdvance();
      }
    };
    currentChannel.onclose = function () {
      if (channel !== currentChannel) return;
      clientLog('datachannel', 'closed', { buffered_amount: currentChannel.bufferedAmount, elapsed_ms: Date.now() - peerStartedAt }, 'WARN');
      if (isTransferActive()) recoverDirectRoute('data channel closed');
      else setConnectionState(wantsConnection ? 'waiting' : 'idle');
    };
    currentChannel.onerror = function () {
      if (channel !== currentChannel) return;
      clientLog('datachannel', 'error', { ready_state: currentChannel.readyState, buffered_amount: currentChannel.bufferedAmount }, 'ERROR');
      if (isTransferActive()) recoverDirectRoute('data channel error');
    };
    currentChannel.onmessage = function (event) {
      if (channel !== currentChannel) return;
      var msg;
      try { msg = JSON.parse(event.data); } catch (error) { clientLog('datachannel', 'message_rejected', { reason: 'invalid_json', bytes: event.data && event.data.byteLength || String(event.data || '').length }, 'WARN'); return; }
      if (!isMessageObject(msg)) { clientLog('datachannel','message_rejected',{reason:'invalid_shape',bytes:event.data&&event.data.byteLength||String(event.data||'').length},'WARN');return; }
      clientLog('datachannel', 'message_received', { type: msg.type, bytes: String(event.data || '').length });
      if (msg.type === 'receiver-ready' && transferState === 'preparing') {
        if (!messageAttempt(msg,['preparing'])) { clientLog('protocol', 'receiver_ready_ignored', { reason: 'attempt_mismatch' }, 'WARN'); return; }
        if(activeAttempt)activeAttempt.protocolStarted=true;
        resumeOffset = Math.max(0, Math.min(file ? file.size : 0, Number(msg.offset) || 0));
        clearTransferTimer();
        clientLog('transfer', 'resume_accepted', { offset: resumeOffset, total: file && file.size, resumed: resumeOffset > 0, checkpoint: msg.checkpoint || '' });
        var generation = ++streamGeneration;
        sendFileChunks(resumeOffset, generation).catch(function (sendError) {
          if (cancelRequested) finishCanceled('Delivery canceled',msg);
          else if (pauseRequested || transferState === 'paused' || resumeWhenConnected || generation !== streamGeneration) clientLog('transfer', 'stream_suspended', { reason: sendError.message, generation: generation });
          else recoverDirectRoute(sendError.message || 'stream interrupted');
        });
      }
      if (msg.type === 'receiver-checkpoint' && messageAttempt(msg)) clientLog('transfer', 'receiver_checkpoint', { offset: Number(msg.offset)||0, total: file&&file.size });
      if (msg.type === 'resume-rejected' && messageAttempt(msg)) {
        clearDirectPending(activeFingerprint);
        failTransfer((msg.message || 'The saved checkpoint no longer matches this file.') + ' Retry to start a fresh delivery.',msg);
      }
      if (msg.type === 'stored') {
        if(msg.attemptId||transferState==='verifying')completeTransfer(msg);
        else clientLog('protocol','message_ignored',{type:'stored',reason:'legacy_receipt_before_verifying'},'WARN');
      }
      if (msg.type === 'transfer-error' && messageAttempt(msg)) {
        if (cancelRequested) finishCanceled(msg.message || 'Delivery canceled and partial file removed.',msg);
        else failTransfer(msg.message || 'Delivery failed. Check BeanHouseTV, then retry.',msg);
      }
    };

    currentPeer.createOffer().then(function (offer) {
      clientLog('webrtc', 'offer_created', { sdp_bytes: offer.sdp ? offer.sdp.length : 0 });
      return currentPeer.setLocalDescription(offer);
    }).then(function () {
      if (pc === currentPeer) sendSignal({ description: currentPeer.localDescription },currentRouteGeneration);
    }).catch(function (error) {
      clientLog('webrtc', 'negotiation_failed', { error: error.message, elapsed_ms: Date.now() - peerStartedAt }, 'ERROR');
      if (isTransferActive()) recoverDirectRoute(error.message || 'negotiation failed');
      else {
        setConnectionState(wantsConnection ? 'waiting' : 'idle');
        setMessage(error.message || 'House Courier could not open the direct route.', true);
      }
    });
  }

  function applySignal(data) {
    if (data && data.type === 'receiver-busy') { handleReceiverBusy(data); return; }
    if(data&&!BatchPolicy.routeGenerationMatches(routeGeneration,data.routeGeneration)){clientLog('webrtc','signal_ignored',{reason:'stale_route_generation',received_generation:Number(data.routeGeneration),route_generation:routeGeneration},'WARN');return;}
    clientLog('webrtc', 'signal_received', { route_generation:data&&data.routeGeneration,has_description: !!data.description, description_type: data.description && data.description.type, has_candidate: !!data.candidate });
    if (!pc) { clientLog('webrtc', 'signal_ignored', { reason: 'no_current_peer' }, 'WARN'); return; }
    var targetPeer=pc,targetGeneration=routeGeneration;
    function addRemoteCandidate(candidate,generation){
      if(pc!==targetPeer||routeGeneration!==targetGeneration||!BatchPolicy.canApplyRemoteCandidate(!!targetPeer.remoteDescription,targetGeneration,generation))return;
      targetPeer.addIceCandidate(candidate).catch(function (error) { if(pc===targetPeer&&routeGeneration===targetGeneration)clientLog('webrtc', 'ice_candidate_failed', { error: error.message }, 'WARN'); });
    }
    function flushRemoteCandidates(){
      var ready=pendingRemoteCandidates.filter(function(entry){return entry.peer===targetPeer&&entry.generation===targetGeneration;});
      pendingRemoteCandidates=pendingRemoteCandidates.filter(function(entry){return entry.peer!==targetPeer||entry.generation!==targetGeneration;});
      ready.forEach(function(entry){addRemoteCandidate(entry.candidate,entry.generation);});
    }
    if (data.description) {
      if(data.description.type==='answer'&&targetPeer.signalingState!=='have-local-offer'){clientLog('webrtc','signal_ignored',{reason:'unexpected_answer_state',state:targetPeer.signalingState},'WARN');return;}
      targetPeer.setRemoteDescription(data.description).then(function(){if(pc!==targetPeer||routeGeneration!==targetGeneration)clientLog('webrtc','signal_completed_stale',{route_generation:targetGeneration},'WARN');else flushRemoteCandidates();}).catch(function (error) {
        clientLog('webrtc', 'remote_description_failed', { error: error.message, description_type: data.description.type }, 'ERROR');
        if(pc===targetPeer&&routeGeneration===targetGeneration)setMessage(error.message || 'House Courier could not finish opening the direct route.', true);
      });
    }
    if (data.candidate) {
      if(BatchPolicy.canApplyRemoteCandidate(!!targetPeer.remoteDescription,targetGeneration,data.routeGeneration))addRemoteCandidate(data.candidate,data.routeGeneration);
      else if(BatchPolicy.bufferRemoteCandidate(pendingRemoteCandidates,{peer:targetPeer,generation:targetGeneration,candidate:data.candidate},128))clientLog('webrtc','ice_candidate_buffered',{route_generation:targetGeneration,pending_count:pendingRemoteCandidates.length});
      else clientLog('webrtc','signal_ignored',{reason:'candidate_buffer_full',route_generation:targetGeneration,pending_count:pendingRemoteCandidates.length},'WARN');
    }
  }

  function waitForBuffer(currentTransferId, generation) {
    return new Promise(function (resolve, reject) {
      var waitingAt = 0;
      function check() {
        if (pauseRequested || generation !== streamGeneration) {
          reject(new Error('Delivery paused'));
          return;
        }
        if (cancelRequested || transferId !== currentTransferId) {
          reject(new Error('Delivery canceled'));
          return;
        }
        if (!channel || channel.readyState !== 'open') {
          reject(new Error('The direct house route closed. Reconnect, then retry.'));
          return;
        }
        if(waitingAt&&BatchPolicy.deadlineExpired(waitingAt,Date.now(),fetchDeadline(60000))){
          clientLog('buffer','drain_timeout',{wait_ms:Date.now()-waitingAt,buffered_amount:channel.bufferedAmount},'ERROR');
          reject(new Error('The direct house route stopped draining. Reconnect and retry from the TV checkpoint.'));
          return;
        }
        if (channel.bufferedAmount < 3 * 1024 * 1024) {
          if (waitingAt) clientLog('buffer', 'drained', { wait_ms: Date.now() - waitingAt, buffered_amount: channel.bufferedAmount });
          resolve();
          return;
        }
        if (!waitingAt) { waitingAt = Date.now(); clientLog('buffer', 'backpressure_started', { buffered_amount: channel.bufferedAmount, low_threshold: channel.bufferedAmountLowThreshold }); }
        setTimeout(check, 25);
      }
      if (channel && channel.bufferedAmount < 12 * 1024 * 1024) resolve();
      else check();
    });
  }

  async function sendFileChunks(startOffset, generation) {
    var currentFile = file;
    var currentTransferId = transferId;
    var readSize = 1024 * 1024;
    var chunkSize = dataChannelChunkSize(pc);
    var offset = 0;
    var resumeFrom = Math.max(0, Math.min(currentFile.size, Number(startOffset) || 0));
    var hasher = new BrowserSha256();
    var started = Date.now();
    var lastPaint = 0;
    var lastMilestone = -1;
    clientLog('transfer', 'browser_stream_started', { file_name: currentFile.name, size: currentFile.size, resume_offset: resumeFrom, read_size: readSize, chunk_size: chunkSize, negotiated_max_message_size: pc&&pc.sctp&&pc.sctp.maxMessageSize, buffered_amount: channel && channel.bufferedAmount });

    while (offset < resumeFrom) {
      if (pauseRequested || generation !== streamGeneration) throw new Error('Delivery paused');
      if (cancelRequested || transferId !== currentTransferId) throw new Error('Delivery canceled');
      var prefix = await currentFile.slice(offset, Math.min(offset + readSize, resumeFrom)).arrayBuffer();
      hasher.update(prefix); offset += prefix.byteLength;
      if (Date.now() - lastPaint >= 250 || offset === resumeFrom) { lastPaint=Date.now(); setTransferState('preparing', 'Validating the saved TV checkpoint · '+Math.floor(offset/Math.max(1,resumeFrom)*100)+'%', Math.floor(resumeFrom/currentFile.size*100)); }
    }

    setTransferState('transferring', resumeFrom ? 'Resuming from '+formatSize(resumeFrom)+'…' : 'Courier en route to BeanHouseTV…', Math.floor(resumeFrom/currentFile.size*100));
    started = Date.now();

    while (offset < currentFile.size) {
      if (pauseRequested || generation !== streamGeneration) throw new Error('Delivery paused');
      if (cancelRequested || transferId !== currentTransferId) throw new Error('Delivery canceled');
      if (!channel || channel.readyState !== 'open') throw new Error('The direct house route closed. Reconnect, then retry.');
      var buffer = await currentFile.slice(offset, Math.min(offset + readSize, currentFile.size)).arrayBuffer();
      hasher.update(buffer);
      var blockOffset = 0;
      while (blockOffset < buffer.byteLength) {
        if (pauseRequested || generation !== streamGeneration) throw new Error('Delivery paused');
        if (cancelRequested || transferId !== currentTransferId) throw new Error('Delivery canceled');
        await waitForBuffer(currentTransferId, generation);
        if (pauseRequested || generation !== streamGeneration) throw new Error('Delivery paused');
        if (cancelRequested || transferId !== currentTransferId) throw new Error('Delivery canceled');
        if (!channel || channel.readyState !== 'open') throw new Error('The direct house route closed. Reconnect, then retry.');
        var length = Math.min(chunkSize, buffer.byteLength - blockOffset);
        try{channel.send(new Uint8Array(buffer, blockOffset, length));}
        catch(sendError){clientLog('datachannel','chunk_send_failed',{chunk_size:length,negotiated_chunk_size:chunkSize,negotiated_max_message_size:pc&&pc.sctp&&pc.sctp.maxMessageSize,error:sendError.message},'ERROR');throw new Error('The direct route rejected a video chunk. Reconnect and resume from the TV checkpoint.');}
        blockOffset += length;
        offset += length;
        var now = Date.now();
        if (now - lastPaint >= 250 || offset === currentFile.size) {
          lastPaint = now;
          var pct = Math.floor(offset / currentFile.size * 100);
          var elapsed = Math.max(0.25, (now - started) / 1000);
          var sessionBytes = Math.max(0, offset - resumeFrom);
          var rate = sessionBytes / elapsed;
          var eta = (currentFile.size - offset) / Math.max(1, rate);
          setProgress(pct, formatSize(rate) + '/s' + (eta ? ' · ' + formatDuration(eta) + ' left' : ''));
          lastProgressAt = now;
          var milestone = Math.floor(pct / 10) * 10;
          if (milestone > lastMilestone) { lastMilestone = milestone; clientLog('transfer', 'browser_stream_progress', { sent: offset, session_sent: sessionBytes, resume_offset: resumeFrom, total: currentFile.size, percent: pct, rate: rate, eta_seconds: eta, buffered_amount: channel.bufferedAmount }); }
        }
      }
    }
    if (pauseRequested || generation !== streamGeneration) throw new Error('Delivery paused');
    if (cancelRequested || transferId !== currentTransferId) throw new Error('Delivery canceled');
    var digest = hasher.digestHex();
    channel.send(JSON.stringify({ type: 'file-end', protocolVersion: 2, transferId: currentTransferId, attemptId:activeAttempt&&activeAttempt.attemptId, fingerprint: activeFingerprint, size: currentFile.size, sha256: digest }));
    clientLog('protocol', 'file_end_sent', { size: currentFile.size, sha256: digest, resume_offset: resumeFrom, elapsed_ms: Date.now() - started, average_rate: (currentFile.size-resumeFrom) / Math.max(.001, (Date.now() - started) / 1000), buffered_amount: channel.bufferedAmount });
    setTransferState('verifying', 'BeanHouseTV is checking the delivery…', 100);
    armTransferTimeout(['verifying'], 10 * 60 * 1000, 'BeanHouseTV did not finish the streaming integrity check. Reconnect and retry; a completed receipt will prevent a duplicate.');
  }

  function sendDirectMetadata() {
    if (!file || !channel || channel.readyState !== 'open') return false;
    var mimeType=mediaType(currentItem())||'application/octet-stream';
    clientLog('protocol', 'file_meta_sent', { file_name: file.name, size: file.size, mime: mimeType, buffered_amount: channel.bufferedAmount, resumed: !!resumeOffset });
    channel.send(JSON.stringify({
      type: 'file-meta', protocolVersion: 2, transferId: transferId,
      attemptId:activeAttempt&&activeAttempt.attemptId,routeGeneration:routeGeneration,
      fingerprint: activeFingerprint, name: file.name, size: file.size,
      mime: mimeType, lastModified: Number(file.lastModified) || 0
    }));
    return true;
  }

  function pauseDirectTransfer() {
    if (nativeOffer || !isTransferActive() || transferState === 'canceling' || transferState === 'verifying') return;
    if (transferState === 'paused') {
      pauseRequested = false;
      resumeWhenConnected = true;
      routeRecoveryAttempt = 0;
      routeRecoveryStartedAt = Date.now();
      var resumeItem = currentItem();
      if (resumeItem) resumeItem.deliveryState = 'reconnecting';
      setTransferState('stalled', 'Reopening the route from the TV checkpoint…');
      clientLog('transfer', 'resume_requested', { queue_id: activeQueueId });
      scheduleRouteRecovery('user resumed', 0);
      return;
    }
    pauseRequested = true;
    resumeWhenConnected = false;
    streamGeneration++;
    clearTransferTimer();
    clearTimeout(routeRecoveryTimer);
    var item = currentItem();
    if (item) item.deliveryState = 'paused';
    closeDirectRoute('user paused transfer');
    setConnectionState(wantsConnection ? 'waiting' : 'idle');
    setTransferState('paused', 'Paused safely · the TV checkpoint will be used when you resume');
    clientLog('transfer', 'paused_by_user', { queue_id: activeQueueId, elapsed_ms: Date.now() - transferStartedAt });
  }

  function toggleTransferPause() {
    if(!nativeOffer){pauseDirectTransfer();return;}
    if(!isTransferActive()||transferState==='canceling'||transferState==='verifying'||nativeControlPending)return;
    if(!ws||ws.readyState!==WebSocket.OPEN){setQueueMessage('The control route is unavailable. Reconnect before changing pause state.',true);return;}
    var action=transferState==='paused'?'resume':'pause';nativeControlPending=action;
    ws.send(JSON.stringify({type:'transfer-control',transferId:transferId,attemptId:activeAttempt&&activeAttempt.attemptId,action:action}));
    progressLabel.textContent=action==='resume'?'Asking BeanHouseTV to resume…':'Asking BeanHouseTV to pause safely…';renderControls();
    clearTimeout(nativeControlTimer);nativeControlTimer=setTimeout(function(){if(nativeControlPending===action){nativeControlPending='';setQueueMessage('BeanHouseTV did not confirm '+action+'. Check its Transfers panel and try again.',true);renderControls();}},5000);
    clientLog('transfer','native_pause_control_sent',{action:action,queue_id:activeQueueId});
  }

  function beginTransfer() {
    syncCurrentFile();
    if (!file || isTransferActive() || !connected || beginPending) return;
    var item = currentItem();
    if(item&&item.identityError){setQueueMessage('This video cannot be read. Re-select it or check file access before sending.',true);return;}
    if(!item.contentFingerprint){
      beginPending=true;var queuedId=item.id,identityFailed=false;setQueueMessage('Confirming this video’s identity before delivery…');renderControls();
      sampledFileFingerprint(item.file).then(function(fingerprint){if(staged.indexOf(item)!==-1)item.contentFingerprint=fingerprint;}).catch(function(error){identityFailed=true;setQueueMessage('Could not read this video for delivery: '+error.message,true);}).finally(function(){beginPending=false;renderControls();if(!identityFailed&&staged.some(function(candidate){return candidate.id===queuedId;}))beginTransfer();});return;
    }
    if (item) item.historyRecorded = false;
    if (item) item.deliveryState = 'active';
    cancelRequested = false;
    pauseRequested = false;
    resumeWhenConnected = false;
    streamGeneration++;
    routeRecoveryAttempt = 0;
    routeRecoveryStartedAt = 0;
    if (nativeOffer && nativeOffer.token) { transferId = nativeOffer.token; activeFingerprint = ''; }
    else { var pending=pendingForFile(item);transferId=pending.transferId;activeFingerprint=pending.fingerprint;pending.updatedAt=Date.now();persistDirectPending(); }
    var attempt=beginAttempt(item,transferId);
    resumeOffset = 0;
    transferStartedAt = Date.now();
    lastProgressAt = transferStartedAt;
    clientLog('transfer', 'started', { queue_id: activeQueueId, attempt_id:attempt.attemptId, attempt_generation:attempt.generation, file_name: file.name, size: file.size, mime: file.type || '', transport: nativeOffer ? 'http-offer' : 'webrtc-datachannel', queue_remaining: staged.length });
    setTransferState('preparing', 'Preparing a place in the BeanHouse library…', 0);
    armTransferTimeout(['preparing'], 45000, 'BeanHouseTV did not respond. Check its Transfers panel, then retry.');

    if (nativeOffer && ws && ws.readyState === WebSocket.OPEN) {
      clientLog('protocol', 'http_offer_sent', { file_name: nativeOffer.name, size: nativeOffer.size });
      ws.send(JSON.stringify({
        type: 'http-offer',
        transferId: transferId,
        attemptId: attempt.attemptId,
        name: nativeOffer.name,
        size: nativeOffer.size,
        url: nativeOffer.url
      }));
      return;
    }
    if (sendDirectMetadata()) return;
    recoverDirectRoute('route closed before delivery began');
  }

  function cancelTransfer() {
    if (!isTransferActive() || transferState === 'canceling') return;
    var routeWasOpen = !!(channel && channel.readyState === 'open');
    cancelRequested = true;
    clearTimeout(nativeControlTimer);nativeControlPending='';
    clearTransferTimer();
    clientLog('transfer', 'cancel_requested', { state: transferState, transport: nativeOffer ? 'http-offer' : 'webrtc-datachannel', elapsed_ms: transferStartedAt ? Date.now() - transferStartedAt : 0 });
    setTransferState('canceling', 'Calling the courier back…');
    if (nativeOffer && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'transfer-control', transferId: transferId, attemptId:activeAttempt&&activeAttempt.attemptId, action: 'cancel' }));
    }
    if (channel && channel.readyState === 'open') {
      channel.send(JSON.stringify({ type: 'file-cancel', transferId: transferId, attemptId:activeAttempt&&activeAttempt.attemptId }));
    } else if (!nativeOffer && transferState === 'canceling') {
      pauseRequested = false;
      resumeWhenConnected = true;
      if (ws && ws.readyState === WebSocket.OPEN) startPeer();
      else if (wantsConnection) registerSender();
    }
    var cancelTimeout = nativeOffer ? 5000 : routeWasOpen ? 1200 : 8000;
    transferTimer = setTimeout(function () {
      if (transferState === 'canceling') { clientLog('timeout', 'cancel_confirmation_timeout', { timeout_ms: cancelTimeout }, 'WARN'); finishCanceled('Delivery canceled on this device'); }
    }, cancelTimeout);
  }

  pairForm.onsubmit = function (event) {
    event.preventDefault();
    if (connected) { stopConnection(); return; }
    if (wantsConnection) {
      stopConnection();
      return;
    }
    stoppedByUser = false;
    wantsConnection = true;
    clientLog('connection', 'requested_by_user', { online: navigator.onLine });
    setMessage('Calling House Courier…');
    registerSender();
  };

  // H1 (cycle-7): inbound-silence watchdog. The server broadcasts {type:'tick'}
  // every 30s precisely so clients can detect a silently-dead link (power cut,
  // kernel hang, Wi-Fi drop — no FIN ever arrives). Any frame bumps
  // lastInboundAt; three missed ticks on an OPEN socket forces a reconnect
  // instead of trusting the browser's own TCP timeout (minutes to never).
  setInterval(function () {
    if (!wantsConnection || !ws || ws.readyState !== WebSocket.OPEN || !lastInboundAt) return;
    var silentMs = Date.now() - lastInboundAt;
    if (silentMs <= SILENCE_LIMIT_MS) return;
    clientLog('watchdog', 'inbound_silence_reconnect', { silent_ms: silentMs, limit_ms: SILENCE_LIMIT_MS, connection_state: connectionState, active_transfer: isTransferActive() }, 'WARN');
    try { ws.close(4002, 'Inbound-silence watchdog'); } catch (ignored) {}
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(function () { if (wantsConnection && !connected) registerSender(); }, 250);
  }, 30000);

  document.addEventListener('visibilitychange', function () {
    clientLog('browser', 'visibility_changed', { state: document.visibilityState, active_transfer: isTransferActive(), wants_connection: wantsConnection });
    // H2 (cycle-7): the control center stays live in the background — no more
    // teardown on hidden (the mirror keeps flowing; the server tick keeps the
    // socket honest). On return to the foreground, nudge like the phone does:
    // background timer throttling or a silent drop may have killed the socket,
    // so reconnect immediately with the backoff reset.
    if (document.hidden) {
      if (!isTransferActive()) clearAutoAdvance(false);
      return;
    }
    if (wantsConnection && !stoppedByUser && (!ws || ws.readyState !== WebSocket.OPEN)) {
      reconnectAttempt = 0;
      clearTimeout(reconnectTimer);
      clientLog('reconnect', 'foreground_nudge', { connection_state: connectionState });
      setMessage('Calling House Courier back…');
      registerSender();
    }
  });

  window.addEventListener('beforeunload', function (event) {
    if (!BatchPolicy.shouldWarnBeforeUnload(isTransferActive(),staged)) return;
    event.preventDefault();
    event.returnValue = isTransferActive()?'A BeanHouseTV delivery is still active.':'Staged videos will be lost if this page closes.';
  });

  StructuredLog.installBrowserUnhandled(window,function(input){clientLog(input.component,input.event,Object.assign({},input.details||{},{error:input.error}),input.severity,input.operation);});
  // "Which host am I dialing" made explicit once per page load (stale-signal-host
  // bug class): the signaling host is always the page origin for the browser
  // sender, so origin + ws scheme in one line settles it at a glance.
  clientLog('connectivity', 'host_resolved', { origin: location.origin, ws_host: location.host, ws_scheme: location.protocol === 'https:' ? 'wss' : 'ws', app_version: appVersion, debug_logging: debugLoggingEnabled });
  window.addEventListener('online', function () { clientLog('browser', 'network_online', {});if(wantsConnection&&isTransferActive()&&!nativeOffer)scheduleRouteRecovery('network restored',0);else if (wantsConnection && !connected) registerSender(); scheduleDiagnosticFlush(0); });
  window.addEventListener('offline', function () { clearTimeout(reconnectTimer);clearTimeout(busyRetryTimer);clearTimeout(routeRecoveryTimer);if(wantsConnection)setConnectionState('waiting');if(isTransferActive()&&!nativeOffer){routeRecoveryAttempt=0;routeRecoveryStartedAt=0;}clientLog('browser', 'network_offline', { active_transfer: isTransferActive() }, 'WARN'); setMessage(isTransferActive()?'Network offline · the current delivery will resume when this device reconnects.':'This browser is offline. Staged videos are still here.', true);if(isTransferActive()&&!nativeOffer)progressLabel.textContent='Network offline · waiting to resume from the TV checkpoint'; });

  fileInput.onchange = function () { chooseFiles(fileInput.files); fileInput.value = ''; };
  function fileDrag(event){var transfer=event&&event.dataTransfer;if(!transfer)return false;var types=Array.prototype.slice.call(transfer.types||[]);return !!(transfer.files&&transfer.files.length)||types.indexOf('Files')!==-1;}
  function preventFileNavigation(event){if(!fileDrag(event))return;event.preventDefault();if(event.type==='drop'&&!(event.target instanceof Node&&drop.contains(event.target)))setQueueMessage(fileInput.disabled?'Finish or cancel the active delivery before adding videos.':'Drop videos on the “Choose or drop videos” area.',fileInput.disabled);}
  window.addEventListener('dragover',preventFileNavigation);
  window.addEventListener('drop',preventFileNavigation);
  drop.ondragover = function (event) {
    event.preventDefault();
    if (fileInput.disabled) return;
    drop.classList.add('drag');
  };
  drop.ondragleave = function () { drop.classList.remove('drag'); };
  drop.ondrop = function (event) {
    event.preventDefault();
    drop.classList.remove('drag');
    if (fileInput.disabled) { setQueueMessage('Finish or cancel the active delivery before adding videos.',true);return; }
    chooseFiles(event.dataTransfer.files);
  };
  clearButton.onclick = function () {
    if (isTransferActive()) return;
    clientLog('selection', 'queue_cleared', { count: staged.length, bytes: staged.reduce(function (sum, item) { return sum + item.size; }, 0) });
    staged.forEach(cancelInspection);
    staged = [];
    activeQueueId = null;
    file = null;
    nativeOffer = null;
    fileInput.value = '';
    resetTransferFeedback();
    renderQueue();
    fileInput.focus();
    setQueueMessage('Choose videos for the next delivery.');
  };
  queueElement.onclick = function (event) {
    var button = event.target.closest('[data-queue-action]');
    if (!button) return;
    var index = staged.findIndex(function (item) { return item.id === button.dataset.queueId; });
    if (index < 0) return;
    var action = button.dataset.queueAction;
    if (isTransferActive() && staged[index].id === activeQueueId) return;
    if ((action === 'retry' || action === 'skip') && isTransferActive()) return;
    var interruptedCountdown=!!autoAdvanceDeadline;if(interruptedCountdown)clearAutoAdvance(true);
    if (action === 'remove') { cancelInspection(staged[index]); staged.splice(index, 1); }
    if (action === 'retry') {
      staged[index].deliveryState = 'queued'; staged[index].historyRecorded = false; activeQueueId = staged[index].id; resetTransferFeedback();
      if(staged[index].identityError){cancelInspection(staged[index]);staged[index].identityError='';staged[index].contentFingerprint='';staged[index].duplicateOf='';staged[index].preflightReason='';inspectItem(staged[index]);}
    }
    if (action === 'skip') { staged[index].deliveryState = 'skipped'; activeQueueId = null; resetTransferFeedback(); }
    if (action === 'up' && index > 0) { var up = staged[index - 1]; staged[index - 1] = staged[index]; staged[index] = up; }
    if (action === 'down' && index < staged.length - 1) { var down = staged[index + 1]; staged[index + 1] = staged[index]; staged[index] = down; }
    if (action !== 'retry') { var nextItem = BatchPolicy.next(staged, activeQueueId); activeQueueId = nextItem ? nextItem.id : null; }
    nativeOffer = null;
    clientLog('selection', 'queue_changed', { action: action, queue_id: button.dataset.queueId, position: index, count: staged.length });
    if (!staged.length) resetTransferFeedback();
    setQueueMessage((staged.length ? staged.length + (staged.length === 1 ? ' video staged.' : ' videos staged.') : 'The courier queue is empty.')+(interruptedCountdown?' Batch countdown stopped.':''));
    renderQueue();
  };
  sendButton.onclick = function () {
    autoAdvanceSuspended = false;
    if (transferState === 'complete') {
      resetTransferFeedback();
      if (staged.length) beginTransfer();
      else fileInput.click();
      return;
    }
    beginTransfer();
  };
  clearHistoryButton.onclick = function () {
    if(!history.length)return;
    var entries=new Set(history),requested=history.length;
    requestSourceDecision('clear-history',null,requested).then(function(confirmed){
      if(!confirmed)return;
      var previous=history;history=history.filter(function(entry){return !entries.has(entry);});
      if(!saveHistory()){history=previous;renderHistory();historyMessage.textContent='Recent journeys could not be cleared because local storage is unavailable. Nothing was removed.';historyMessage.className='history-message error';historyHeading.setAttribute('tabindex','-1');historyHeading.focus();clientLog('history','clear_failed',{reason:'persistence_unavailable',count:requested},'WARN');return;}
      renderHistory();
      historyMessage.textContent=requested+(requested===1?' recent journey was':' recent journeys were')+' cleared.';historyMessage.className='history-message';
      historyHeading.setAttribute('tabindex','-1');historyHeading.focus();
      clientLog('history', 'cleared', {count:requested});
    });
  };
  exportDiagnostics.onclick = function () {
    if(exportDiagnostics.disabled)return;
    var original=exportDiagnostics.textContent;exportDiagnostics.disabled=true;exportDiagnostics.textContent='Collecting diagnostics…';
    var exportRequestId=randomId();
    var logged=clientLog('diagnostics', 'export_requested', { request_id:exportRequestId,route:'/api/diagnostics',count: clientEvents.length, history_count: history.length });
    fetchWithTimeout('/api/diagnostics',{headers:{'X-Beam-Request-ID':exportRequestId}},8000,'Diagnostics export').then(function(response){if(!response.ok)throw new Error('Diagnostics collector returned '+response.status);return responseTextWithTimeout(response,15000,'Diagnostics export');}).then(function(serverBody){
      var pending=clientEvents.slice(BatchPolicy.diagnosticPendingStart(clientEvents,diagnosticLastUploaded));
      var manifest={time:new Date().toISOString(),event:'diagnostic_export_manifest',source:'browser',session_id:sessionId,server_snapshot:true,pending_browser_events:pending.length};
      return{body:JSON.stringify(manifest)+'\n'+serverBody.replace(/\n?$/,'\n')+pending.map(function(item){return JSON.stringify(Object.assign({export_source:'browser-pending'},item));}).join('\n')+(pending.length?'\n':''),name:'beanhouse-tv-combined-diagnostics.jsonl'};
    }).catch(function(error){
      clientLog('diagnostics','combined_export_fallback',{request_id:exportRequestId,route:'/api/diagnostics',error:error.message},'WARN');
      return{body:clientEvents.map(function(item){return JSON.stringify(item);}).join('\n')+'\n',name:'beanhouse-tv-house-courier-browser-diagnostics.jsonl'};
    }).then(function(snapshot){
      var link=document.createElement('a');link.href=URL.createObjectURL(new Blob([snapshot.body],{type:'application/x-ndjson'}));link.download=snapshot.name;document.body.appendChild(link);link.click();setTimeout(function(){URL.revokeObjectURL(link.href);link.remove();},0);
      clientLog('diagnostics','exported',{request_id:exportRequestId,route:'/api/diagnostics',event_id:logged.event_id,name:snapshot.name,bytes:snapshot.body.length});
    }).finally(function(){exportDiagnostics.disabled=false;exportDiagnostics.textContent=original;});
  };
  cancelButton.onclick = cancelTransfer;
  pauseButton.onclick = toggleTransferPause;
  stopAutoButton.onclick = function () {
    clearAutoAdvance(true);
    progressLabel.textContent = 'Batch countdown stopped · the next video is still queued';
    if(!sendButton.disabled)sendButton.focus();
    clientLog('batch', 'auto_advance_stopped', { queue_id: activeQueueId });
  };
  autoAdvanceToggle.onchange = function () {
    autoAdvanceEnabled = autoAdvanceToggle.checked;
    autoAdvanceSuspended = false;
    storageWrite('beanhouse:courier-auto-advance', String(autoAdvanceEnabled), 'batch preference');
    clientLog('batch', 'auto_advance_preference_changed', { enabled: autoAdvanceEnabled });
    if (!autoAdvanceEnabled) clearAutoAdvance(false);
    else if (transferState === 'complete') scheduleAutoAdvance();
  };
  refreshSourcesButton.onclick = function () { setSourceMessage('Refreshing shared folders…'); refreshSources('Shared folders refreshed.'); };
  validateSourceButton.onclick = function () {
    var candidate = sourcePath.value.trim();
    if (!candidate) { sourcePath.focus(); setSourceMessage('Enter a folder path to check.', 'error'); return; }
    var generation=++sourceValidationGeneration;sourceValidationPending=true;applySourceAdminBusy();setSourceMessage('Checking that folder…');
    sourceRequest('/api/source-roots/validate', { method: 'POST', body: JSON.stringify({ path: candidate }) },'validate')
      .then(function (body) { if(generation!==sourceValidationGeneration||sourcePath.value.trim()!==candidate)return;sourcePath.value = body.path; setSourceMessage('Folder is readable and ready to share.', 'success'); })
      .catch(function (error) { if(generation===sourceValidationGeneration)setSourceMessage(error.message, 'error'); })
      .finally(function () { if(generation===sourceValidationGeneration){sourceValidationPending=false;applySourceAdminBusy();} });
  };
  sourcePath.addEventListener('input',function(){sourceValidationGeneration++;sourceValidationPending=false;applySourceAdminBusy();});
  sourceForm.onsubmit = function (event) {
    event.preventDefault();
    if(sourceValidationPending||sourceAddPending||sourcePendingIds.size)return;
    var candidate = sourcePath.value.trim();
    if (!candidate) { sourcePath.focus(); setSourceMessage('Enter a folder path to share.', 'error'); return; }
    var submittedName=sourceName.value.trim(),generation=++sourceMutationGeneration;sourceAddPending=true;sourceLoadGeneration++;applySourceAdminBusy();setSourceMessage('Adding shared folder…');
    sourceRequest('/api/source-roots', { method: 'POST', body: JSON.stringify({ path: candidate, name: submittedName }) },'source')
      .then(function (body) { if(generation!==sourceMutationGeneration)return;if(sourcePath.value.trim()===candidate&&sourceName.value.trim()===submittedName)sourceForm.reset();return refreshSources('“' + body.source.name + '” is now available to the TV library.'); })
      .catch(function (error) { if(generation===sourceMutationGeneration)setSourceMessage(error.message, 'error'); })
      .finally(function () { if(generation===sourceMutationGeneration){sourceAddPending=false;applySourceAdminBusy();} });
  };
  sourceList.onclick = function (event) {
    var button = event.target.closest('[data-source-action]'); if (!button) return;
    var id = button.dataset.sourceId, action = button.dataset.sourceAction;
    var source = sharedSources.find(function (item) { return item.id === id; }); if (!source) return;
    if (action === 'rename') {
      requestSourceDecision(action, source).then(function (nextName) {
        if (nextName == null) return;
        if (!nextName) { setSourceMessage('A shared folder name cannot be empty.', 'error'); return; }
        var focusRequest={id:id,action:action};sourceFocusRequest=focusRequest;
        sourceLoadGeneration++;setSourceMessage('Renaming “' + source.name + '”…');
        withSourceRowBusy(id, function () { return sourceRequest('/api/source-roots/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ name: nextName }) },'source'); })
          .then(function () { return refreshSources('Shared folder renamed to “' + nextName + '”.'); }).then(function(){restoreSourceActionFocus(id,action,focusRequest);}).catch(function (error) { setSourceMessage(error.message, 'error');restoreSourceActionFocus(id,action,focusRequest); });
      });
    }
    if (action === 'rescan') {
      var focusRequest={id:id,action:action};sourceFocusRequest=focusRequest;
      sourceLoadGeneration++;setSourceMessage('Scanning “' + source.name + '” for videos…');
      withSourceRowBusy(id, function () { return sourceRequest('/api/source-roots/' + encodeURIComponent(id) + '/rescan', { method: 'POST', body: '{}' },'rescan'); })
        .then(function (body) { return refreshSources(sourceScanSummary(body.lastScan)); }).then(function(){restoreSourceActionFocus(id,action,focusRequest);}).catch(function (error) { setSourceMessage(error.message, 'error');restoreSourceActionFocus(id,action,focusRequest); });
    }
    if (action === 'remove') {
      requestSourceDecision(action, source).then(function (confirmed) {
        if (!confirmed) return;
        var focusRequest={id:id,action:action};sourceFocusRequest=focusRequest;
        sourceLoadGeneration++;setSourceMessage('Stopping sharing for “' + source.name + '”…');
        withSourceRowBusy(id, function () { return sourceRequest('/api/source-roots/' + encodeURIComponent(id), { method: 'DELETE' },'remove'); })
          .then(function () { return refreshSources('“' + source.name + '” is no longer shared.'); }).then(function(){restoreSourceActionFocus(id,action,focusRequest);}).catch(function (error) { setSourceMessage(error.message, 'error');restoreSourceActionFocus(id,action,focusRequest); });
      });
    }
  };

  clientLog('app', 'logger_ready', {
    user_agent: navigator.userAgent, language: navigator.language, platform: navigator.platform,
    hardware_concurrency: navigator.hardwareConcurrency, device_memory_gb: navigator.deviceMemory,
    screen: { width: screen.width, height: screen.height, pixel_ratio: window.devicePixelRatio },
    media_capabilities: !!navigator.mediaCapabilities, media_source: !!window.MediaSource,
    web_rtc: !!window.RTCPeerConnection, online: navigator.onLine, restored_events: clientEvents.length,
    restored_history: history.length
  });
  renderHistory();
  renderQueue();
  if (!staged.length && Object.keys(directPending).length) setQueueMessage('An interrupted TV delivery can resume. Re-select the same file to continue from its saved checkpoint.');
  renderConnection();
  renderControls();
  renderDiagnosticHealth();
  refreshSources();
  setInterval(renderDiagnosticHealth, 1000);
  scheduleDiagnosticFlush(15000);
})();
