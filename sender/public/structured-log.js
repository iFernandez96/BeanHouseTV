(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BeanHouseStructuredLog = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SECRET_KEY = /(authorization|cookie|token|password|passwd|secret|credential|api[_-]?key)/i;
  var USER_KEY = /^(email|e-mail|username|user_name|phone|phone_number|deviceName|device_name|sourceName|source_name)$/i;
  var FILE_KEY = /^(fileName|file_name|filename)$/i;
  var PATH_KEY = /^(path|.*Path|.*_path|homeDirectory|home_directory|backup|.*Backup|quarantined|.*Quarantined)$/i;
  var URL_KEY = /(?:url|uri|route|endpoint)$/i;
  var DEFAULTS = { maxDepth: 5, maxKeys: 60, maxArray: 50, maxString: 2000 };

  function truncate(value, max) { value = String(value); return value.length > max ? value.slice(0, max) + '…' : value; }
  function redactText(value, max) {
    var text = truncate(value, max || DEFAULTS.maxString);
    text = text.replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]');
    text = text.replace(/([?&][^=&#\s]*(?:token|password|secret|authorization|cookie|credential|api[_-]?key)[^=&#\s]*=)[^&#\s]*/gi, '$1[REDACTED]');
    text = text.replace(/\b[^\s,;:=]*(?:token|password|secret|authorization|cookie|credential|api[_-]?key)[^\s,;:=]*\s*[:=]\s*[^\s,;]+/gi, function (match) { return match.split(/[:=]/)[0] + '=[REDACTED]'; });
    text = text.replace(/(?:\/home\/[^/\s]+|\/Users\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)/g, '[REDACTED_HOME]');
    return text;
  }
  function safeUrl(value) {
    var text = String(value == null ? '' : value);
    try {
      var parsed = new URL(text, 'http://beanhouse.invalid');
      parsed.search = ''; parsed.hash = ''; parsed.username = ''; parsed.password = '';
      return /^https?:\/\//i.test(text) ? parsed.toString() : parsed.pathname;
    } catch (_) { return redactText(text.split(/[?#]/)[0], 1000); }
  }
  function correlationRef(value) {
    if (value == null || value === '') return undefined;
    var text = String(value), first = 2166136261, second = 2246822507;
    for (var i = 0; i < text.length; i += 1) { first ^= text.charCodeAt(i); first = Math.imul(first, 16777619); second ^= text.charCodeAt(text.length-i-1); second = Math.imul(second, 3266489909); }
    return (first >>> 0).toString(16).padStart(8, '0') + (second >>> 0).toString(16).padStart(8, '0');
  }
  function boundedId(value) { return value == null || value === '' ? undefined : redactText(String(value), 128).replace(/[^A-Za-z0-9._:-]/g, '_'); }
  function redactedFile(value) { var match=/\.[A-Za-z0-9]{1,10}$/.exec(String(value||''));return '[REDACTED_FILE]'+(match?match[0].toLowerCase():''); }
  function errorValue(value, options, seen, depth) {
    if (value == null) return undefined;
    var error = value instanceof Error ? value : (typeof value === 'object' ? value : { message: String(value) });
    return {
      type: truncate(error.name || error.type || 'Error', 100),
      message: redactText(error.message || String(value), options.maxString),
      stack: error.stack ? redactText(error.stack, options.maxString) : undefined,
      code: error.code == null ? undefined : truncate(error.code, 100)
    };
  }
  function sanitize(value, key, options, seen, depth) {
    options = Object.assign({}, DEFAULTS, options || {}); key = key || ''; depth = depth || 0;
    seen = seen || (typeof WeakSet === 'function' ? new WeakSet() : null);
    if (SECRET_KEY.test(key)) return '[REDACTED]';
    if (/^(transferId|transfer_id|operationToken|connectionId|connection_id|preparationId|preparation_id|deviceId|device_id|sessionId|session_id|batchId|batch_id)$/i.test(key)) return correlationRef(value);
    if (USER_KEY.test(key)) return value == null ? value : '[REDACTED_USER]';
    if (FILE_KEY.test(key)) return value == null ? value : redactedFile(value);
    if (PATH_KEY.test(key)) return value == null ? value : '[REDACTED_PATH]';
    if (value instanceof Error) return errorValue(value, options, seen, depth);
    if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return String(value);
    if (typeof value === 'string') return URL_KEY.test(key) ? safeUrl(value) : redactText(value, options.maxString);
    if (typeof value === 'function' || typeof value === 'symbol') return '[' + typeof value + ']';
    if (depth >= options.maxDepth) return '[TRUNCATED]';
    if (seen) { if (seen.has(value)) return '[CIRCULAR]'; seen.add(value); }
    var result;
    if (Array.isArray(value)) result = value.slice(0, options.maxArray).map(function (item) { return sanitize(item, '', options, seen, depth + 1); });
    else {
      result = {};
      Object.keys(value).slice(0, options.maxKeys).forEach(function (childKey) { result[childKey] = sanitize(value[childKey], childKey, options, seen, depth + 1); });
    }
    if (seen) seen.delete(value);
    return result;
  }
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(function (key) { return JSON.stringify(key) + ':' + stable(value[key]); }).join(',') + '}';
    return JSON.stringify(value);
  }
  function normalizeSeverity(value) { value = String(value || 'INFO').toUpperCase(); if(value==='WARNING')value='WARN';if(value==='ERR')value='ERROR'; return ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'].indexOf(value) === -1 ? 'INFO' : value; }
  function envelope(input, base) {
    input = input || {}; base = base || {};
    var details = sanitize(input.details || {}, 'details');
    return {
      timestamp: new Date(input.timestamp || Date.now()).toISOString(),
      severity: normalizeSeverity(input.severity || input.level),
      component: redactText(input.component || base.component || 'app', 100),
      route: safeUrl(input.route || base.route || '/'),
      operation: redactText(input.operation || base.operation || input.event || 'event', 120),
      event: redactText(input.event || 'event', 120),
      request_id: boundedId(input.request_id || input.requestId),
      correlation_id: /^[a-f0-9]{16}$/i.test(String(input.correlation_ref||'')) ? String(input.correlation_ref).toLowerCase() : correlationRef(input.correlation_id || input.correlationId),
      details: details,
      error: errorValue(input.error, DEFAULTS)
    };
  }
  function createLogger(options) {
    options = options || {};
    var sink = typeof options.sink === 'function' ? options.sink : function () {};
    var dedupMs = options.dedupMs == null ? 250 : Math.max(0, Number(options.dedupMs));
    var rateWindowMs = options.rateWindowMs == null ? 10000 : Math.max(1, Number(options.rateWindowMs));
    var rateMax = options.rateMax == null ? 100 : Math.max(1, Number(options.rateMax));
    var maxEntries = options.maxEntries == null ? 256 : Math.max(8, Number(options.maxEntries));
    var recent = new Map(), rates = new Map(), suppressedDuplicate=0, suppressedRate=0;
    function prune(map) { while (map.size > maxEntries) map.delete(map.keys().next().value); }
    function log(input) {
      var item = envelope(input, options.base), now = Date.now();
      var signature = stable({ severity: item.severity, component: item.component, route: item.route, operation: item.operation, event: item.event, request_id: item.request_id, correlation_id: item.correlation_id, details: item.details, error: item.error });
      var previous = recent.get(signature);
      if (previous != null && now - previous < dedupMs) { suppressedDuplicate += 1; return null; }
      recent.delete(signature); recent.set(signature, now); prune(recent);
      var rateKey = item.component + '|' + item.event, bucket = rates.get(rateKey);
      if (!bucket || now - bucket.started >= rateWindowMs) bucket = { started: now, count: 0 };
      bucket.count += 1; rates.delete(rateKey); rates.set(rateKey, bucket); prune(rates);
      if (bucket.count > rateMax) { suppressedRate += 1; return null; }
      sink(item); return item;
    }
    return { log: log, stats: function () { return { recent: recent.size, rates: rates.size, suppressedDuplicate:suppressedDuplicate, suppressedRate:suppressedRate }; } };
  }
  function installBrowserUnhandled(target, callback) {
    function onError(event) { callback({ severity: 'ERROR', component: 'browser', operation: 'runtime', event: 'uncaught_error', details: { source: event.filename, line: event.lineno, column: event.colno }, error: event.error || { message: event.message || 'Unknown browser error' } }); }
    function onRejection(event) { callback({ severity: 'ERROR', component: 'browser', operation: 'promise', event: 'unhandled_rejection', error: event.reason || { message: 'Unknown rejected promise' } }); }
    target.addEventListener('error', onError); target.addEventListener('unhandledrejection', onRejection);
    return function () { target.removeEventListener('error', onError); target.removeEventListener('unhandledrejection', onRejection); };
  }
  function installProcessUnhandled(target, callback) {
    function onFatal(error, origin) {
      var rejection = origin === 'unhandledRejection';
      callback({ severity: 'ERROR', component: 'process', operation: rejection ? 'promise' : 'runtime', event: rejection ? 'unhandled_rejection' : 'uncaught_exception', error: error });
    }
    // Node's monitor event observes both fatal exceptions and fatal unhandled
    // rejections without installing handlers that suppress the default exit.
    target.on('uncaughtExceptionMonitor', onFatal);
    return function () { target.removeListener('uncaughtExceptionMonitor', onFatal); };
  }
  return { sanitize: sanitize, safeUrl: safeUrl, correlationRef: correlationRef, envelope: envelope, createLogger: createLogger, installBrowserUnhandled: installBrowserUnhandled, installProcessUnhandled: installProcessUnhandled };
}));
