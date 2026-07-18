(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseStructuredLogging=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';

  var REDACTED='[REDACTED]',TRUNCATED='[TRUNCATED]';
  var sensitiveKey=/(?:^|_)(?:authorization|auth|cookie|credential|password|passwd|passcode|secret|token|api[_-]?key|access[_-]?key|refresh[_-]?token|email|username|phone)(?:$|_)/i;
  function isSensitiveKey(value){value=String(value||'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[-\s]+/g,'_');return sensitiveKey.test(value);}

  function bounded(value,limit){
    value=String(value===undefined||value===null?'':value);limit=Math.max(1,Number(limit)||512);
    value=value.replace(/\b(https?:\/\/)[^\s\/@]+@/gi,'$1'+REDACTED+'@');
    value=value.replace(/(\b(?:authorization|proxy-authorization|cookie|set-cookie)\s*:\s*)[^\r\n]*/gi,'$1'+REDACTED);
    value=value.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi,'$1 '+REDACTED);
    value=value.replace(/([?&](?:access_token|refresh_token|token|auth|authorization|api[_-]?key|key|secret|password|passcode|cookie|credential|email|username|phone)=)[^&#\s]*/gi,'$1'+REDACTED);
    value=value.replace(/("(?:authorization|auth|cookie|credential|password|passwd|passcode|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|email|username|phone)"\s*:\s*")[^"]*(")/gi,'$1'+REDACTED+'$2');
    value=value.replace(/('(?:authorization|auth|cookie|credential|password|passwd|passcode|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|email|username|phone)'\s*:\s*')[^']*(')/gi,'$1'+REDACTED+'$2');
    value=value.replace(/((?:authorization|auth|cookie|credential|password|passwd|passcode|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token|email|username|phone)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,;\r\n}]*)/gi,'$1'+REDACTED);
    value=value.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,REDACTED);
    return value.length>limit?value.slice(0,Math.max(0,limit-1))+'…':value;
  }

  function sanitize(value,options){
    options=options||{};var maxDepth=Math.max(1,Number(options.maxDepth)||4),maxKeys=Math.max(1,Number(options.maxKeys)||40),maxArray=Math.max(1,Number(options.maxArray)||20),maxString=Math.max(16,Number(options.maxString)||512),seen=[];
    function clean(input,depth,key){
      if(isSensitiveKey(key))return REDACTED;
      if(input===null||input===undefined)return input===undefined?null:input;
      if(typeof input==='string')return bounded(input,maxString);
      if(typeof input==='number')return isFinite(input)?input:String(input);
      if(typeof input==='boolean')return input;
      if(typeof input==='function'||typeof input==='symbol')return bounded(String(input),80);
      if(depth>=maxDepth)return TRUNCATED;
      if(seen.indexOf(input)>=0)return'[CIRCULAR]';
      seen.push(input);
      var result,index,keys;
      if(Array.isArray(input)){
        result=[];for(index=0;index<Math.min(input.length,maxArray);index++)result.push(clean(input[index],depth+1,''));
        if(input.length>maxArray)result.push(TRUNCATED+' '+(input.length-maxArray)+' items');
      }else{
        result={};keys=Object.keys(input).slice(0,maxKeys);keys.forEach(function(name){result[bounded(name,80)]=clean(input[name],depth+1,name);});
        if(Object.keys(input).length>maxKeys)result._truncated_keys=Object.keys(input).length-maxKeys;
      }
      seen.pop();return result;
    }
    return clean(value,0,'');
  }

  function sanitizeError(error){
    if(!error)return null;
    if(typeof error==='string')return{name:'Error',message:bounded(error,512),stack:''};
    return{name:bounded(error.name||'Error',80),message:bounded(error.message||String(error),512),stack:bounded(error.stack||'',1600),code:bounded(error.code||'',120)};
  }

  function id(value){return bounded(value||'',160);}
  function normalizeSeverity(value){value=String(value||'INFO').toUpperCase();return['DEBUG','INFO','WARN','ERROR'].indexOf(value)>=0?value:'INFO';}
  function first(details,keys){var value='';keys.some(function(key){if(details&&details[key]!==undefined&&details[key]!==null&&details[key]!==''){value=details[key];return true;}return false;});return value;}

  function envelope(input){
    input=input||{};var details=sanitize(input.details||{}),parsed=Date.parse(input.timestamp||''),timestamp=isFinite(parsed)?new Date(parsed).toISOString():new Date().toISOString(),severity=normalizeSeverity(input.severity),session=id(input.sessionId),request=id(input.requestId||first(details,['request_id','requestId'])),attempt=id(input.attemptId||first(details,['attempt_id','attemptId','playback_id','transfer_id','job_id'])),correlation=id(input.correlationId||first(details,['correlation_id','correlationId','request_id','requestId','playback_id','transfer_id','job_id','source_id'])||attempt||request||session),operation=bounded(input.operation||'event',120),component=bounded(input.component||'app',80),route=bounded(input.route||'unknown',160),failure=sanitizeError(input.error);
    return{
      schema_version:1,timestamp:timestamp,mono_ms:Number(input.monotonicMs)||Date.now(),
      severity:severity,correlation_id:correlation,request_id:request,attempt_id:attempt,
      session_id:session,component:component,route:route,operation:operation,
      details:details,error:failure,
      device:bounded(input.device||'Samsung TV',80),app_version:bounded(input.appVersion||'',40),brand:bounded(input.brand||'BeanHouseTV',80)
    };
  }

  function uploadEnvelope(item){
    item=item&&typeof item==='object'?item:{};
    var out={},keys=Object.keys(item),index;
    for(index=0;index<keys.length;index++)out[keys[index]]=item[keys[index]];
    out.time=out.timestamp;out.level=out.severity;out.event=out.operation;out.context=out.details;
    return out;
  }

  function stable(value){
    if(value===null||typeof value!=='object')return JSON.stringify(value);
    if(Array.isArray(value))return'['+value.map(stable).join(',')+']';
    return'{'+Object.keys(value).sort().map(function(key){return JSON.stringify(key)+':'+stable(value[key]);}).join(',')+'}';
  }

  function dedupKey(item){return[item.severity,item.component,item.operation,item.correlation_id,stable(item.details),stable(item.error)].join('|');}

  return{REDACTED:REDACTED,bounded:bounded,sanitize:sanitize,sanitizeError:sanitizeError,envelope:envelope,uploadEnvelope:uploadEnvelope,dedupKey:dedupKey};
});
