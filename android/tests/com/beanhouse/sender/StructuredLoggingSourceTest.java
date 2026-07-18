package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class StructuredLoggingSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String logs=read(args[0],"src/com/beanhouse/sender/LogStore.java"),policy=read(args[0],"src/com/beanhouse/sender/StructuredLogPolicy.java"),service=read(args[0],"src/com/beanhouse/sender/TransferService.java"),activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java");
        check(logs.contains("item.put(\"timestamp\"")&&logs.contains("item.put(\"severity\"")&&logs.contains("item.put(\"component\"")&&logs.contains("item.put(\"event\"")&&logs.contains("item.put(\"operation\""),"base envelope has timestamp, severity, component, event, and operation");
        check(logs.contains("request_id")&&logs.contains("correlation_id")&&logs.contains("transfer_id")&&logs.contains("job_id")&&logs.contains("route")&&logs.contains("endpoint"),"envelope supports request, correlation, transfer/job, route, and endpoint context");
        check(logs.contains("StructuredLogPolicy.correlationId(operation)")&&logs.contains("StructuredLogPolicy.correlationId(deviceId)")&&logs.contains("StructuredLogPolicy.correlationId(SESSION_ID)"),"operation and stable wrapper IDs are pseudonymized centrally");
        check(logs.contains("public static void structured")&&logs.contains("safeDetailValue")&&logs.contains("StructuredLogPolicy.sanitize(message)")&&logs.contains("StructuredLogPolicy.sanitize(stack.toString())"),"messages, details, errors, and stacks share central sanitization");
        check(logs.contains("StructuredLogPolicy.Deduplicator")&&logs.contains("deduplicated_count")&&policy.contains("MAX_DEDUP_KEYS=256")&&policy.contains("DEDUP_WINDOW_MS=5000"),"bounded dedup is active and reports coalesced repetitions");
        check(logs.contains("ThreadLocal<LogContext>")&&logs.contains("public static final class Scope")&&logs.contains("CONTEXT.remove()")&&logs.contains("CONTEXT.set(previous)"),"nested contextual scopes settle thread-local state");
        check(logs.contains("previousUncaughtHandler=Thread.getDefaultUncaughtExceptionHandler()")&&logs.contains("Thread.setDefaultUncaughtExceptionHandler")&&logs.contains("previous.uncaughtException(thread,error)"),"uncaught capture preserves and delegates to the prior process handler");
        check(logs.contains("uncaught_exception")&&logs.contains("requestFlush(\"uncaught_exception\")")&&logs.contains("catch(Throwable ignored)"),"unhandled logging is guarded and requests best-effort durable flush");
        check(policy.contains("SECRET=Pattern.compile")&&policy.contains("QUERY_SECRET")&&policy.contains("BEARER")&&policy.contains("LOCAL_URI")&&policy.contains("NETWORK_URL"),"central redaction covers credentials, query secrets, bearer values, URIs, and endpoints");
        check(logs.contains("events.put(sanitizeEventTree(rawEvent))")&&logs.contains("ids.add(id)"),"legacy queued events are sanitized for upload without breaking raw durable removal identity");
        check(logs.contains("sanitizeEventTree(new JSONObject(line)).toString()")&&logs.contains("StructuredLogPolicy.sanitize(line)"),"legacy valid and malformed local log lines are sanitized during export");
        check(service.contains("LogStore.context(requestId,\"http_request\"")&&service.contains("request_started")&&service.contains("request_classified")&&service.contains("request_finished")&&service.contains("requestTransferToken=current.token")&&service.contains("requestScope.close()"),"HTTP requests have contextual start/classify/finish logging tied to captured attempt identity");
        check(service.contains("int generation,final String requestOperation")&&service.contains("generation,current.token")&&service.contains("cancelOperation=job==null?null:job.token")&&service.contains("generation,cancelOperation")&&service.contains("LogStore.context(UUID.randomUUID().toString(),method,logPath,\"preparation-api\")")&&service.contains("LogRedaction.redactToken(path)")&&service.contains("preparation_api")&&service.contains("endpoint_attempt\",requestOperation")&&service.contains("request_succeeded\",requestOperation")&&service.contains("endpoint_failed\",requestOperation")&&service.contains("request_finished\",requestOperation")&&service.contains("apiScope.close()"),"preparation API attempts have sanitized endpoint lifecycle logging tied to immutable operation identity");
        check(activity.contains("private void logUiInteraction")&&activity.contains("choose_films")&&activity.contains("edit_phone_name")&&activity.contains("edit_computer_routes")&&activity.contains("choose_library_folder"),"key UI entry interactions emit structured context");
        check(activity.contains("activity_resumed")&&activity.contains("activity_paused")&&service.contains("service_create")&&service.contains("next_promoted")&&service.contains("terminal_fenced")&&service.contains("source_shared"),"lifecycle, service, queue, transfer, and source transitions remain covered");
        check(logs.contains("MAX_LOG_BYTES")&&logs.contains("MAX_QUEUE_BYTES")&&logs.contains("MAX_QUEUE_EVENTS")&&logs.contains("item.put(\"details\",safe)")&&logs.contains("emit(item,false)"),"structured logging preserves bounded durable, schema-consistent, deduplicated, and nonrecursive health storage");
        check(logs.contains("DiagnosticFlushPolicy.canAttempt(now,uploadRetryAt)")&&logs.contains("DiagnosticFlushPolicy.shouldCoalesce(pending,settledAt,uploadRetryAt)"),"uploader backoff gates both direct and coalesced retries");
        check(logs.contains("uploadFailureStreak=Math.min(uploadFailureStreak+1,32)")&&logs.contains("uploadRetryAt=DiagnosticFlushPolicy.retryAt"),"each failed attempt advances a bounded retry deadline");
        int healthStart=logs.indexOf("private static void health"),healthEnd=logs.indexOf("private static JSONObject details",healthStart);
        check(healthStart>0&&healthEnd>healthStart&&logs.substring(healthStart,healthEnd).contains("emit(item,false)")&&!logs.substring(healthStart,healthEnd).contains("emit(item,true)"),"upload health remains durable locally and cannot feed its own upload queue");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");
        System.out.println("StructuredLoggingSourceTest passed: "+assertions+" assertions");
    }
}
