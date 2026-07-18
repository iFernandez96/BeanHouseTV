package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle6Loop3DiscrepancySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}
    private static int count(String value,String needle){int total=0,offset=0;while((offset=value.indexOf(needle,offset))>=0){total++;offset+=needle.length();}return total;}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String policy=read(args[0],"src/com/beanhouse/sender/StructuredLogPolicy.java");
        String logs=read(args[0],"src/com/beanhouse/sender/LogStore.java");
        String service=read(args[0],"src/com/beanhouse/sender/TransferService.java");
        String activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java");
        String signal=read(args[0],"src/com/beanhouse/sender/SignalClient.java");
        // The signaling target log lines now live in the extracted transport base.
        String transport=read(args[0],"src/com/beanhouse/sender/WebSocketConnection.java");

        check(policy.contains("NETWORK_VALUE=Pattern.compile")&&policy.contains("hosts?|targets?"),"free-text redaction covers scalar and list-valued signal targets");
        check(policy.contains("(?:content|file)%3a%2f%2f")&&policy.contains("data/(?:user"),"encoded provider URIs and private app paths are redacted");
        check(policy.contains("IPV4=Pattern.compile")&&policy.contains("IPV4.matcher(safe).replaceAll(\"[host]\")"),"unlabeled IPv4 endpoints are removed from free text");
        check(policy.contains("uri.getHost()==null&&!raw.contains(\"://\")")&&policy.contains("new URI(\"//\"+raw)"),"scheme-less endpoint fields pass through host pseudonymization");

        check(logs.contains("safe.put(key,sanitizeTree(key,value))"),"new structured details retain recursive field-aware sanitization");
        int emit=logs.indexOf("private static void emit");
        int write=logs.indexOf("private static void writeEvent",emit);
        String emitBody=logs.substring(emit,write);
        check(emitBody.contains("item.optString(\"error\")")&&emitBody.contains("String.valueOf(item.opt(\"details\"))"),"dedup identity distinguishes actual error and structured detail content");
        int health=logs.indexOf("private static void health");
        int details=logs.indexOf("private static JSONObject details",health);
        String healthBody=logs.substring(health,details);
        check(healthBody.contains("item.put(\"details\",safe)")&&!healthBody.contains("item.put(StructuredLogPolicy"),"diagnostic health uses the same nested details schema");
        check(healthBody.contains("emit(item,false)")&&!healthBody.contains("writeEvent(item,false)"),"diagnostic health shares bounded dedup without entering its own upload queue");
        check(healthBody.contains("warning?\"WARN\":\"INFO\"")&&healthBody.contains("detail.has(\"healthy\")"),"diagnostic failures and unhealthy endpoint results receive warning severity");
        check(logs.contains("events.put(sanitizeEventTree(rawEvent))")&&logs.contains("ids.add(id)")&&logs.contains("sanitizeEventTree(new JSONObject(line)).toString()"),"legacy upload and export remain sanitized without breaking raw deletion identity");
        check(logs.contains("previousUncaughtHandler=Thread.getDefaultUncaughtExceptionHandler()")&&logs.contains("previous.uncaughtException(thread,error)")&&logs.contains("catch(Throwable ignored)"),"uncaught capture remains guarded and chained");

        int request=service.indexOf("private JSONObject prepareRequest");
        int readLimited=service.indexOf("private String readLimited",request);
        String requestBody=service.substring(request,readLimited);
        check(requestBody.contains("final String requestOperation")&&!requestBody.contains("job==null?null:job.token"),"preparation request logging never re-reads mutable current-job identity");
        check(requestBody.contains("endpoint_attempt\",requestOperation")&&requestBody.contains("request_succeeded\",requestOperation")&&requestBody.contains("endpoint_failed\",requestOperation")&&requestBody.contains("request_finished\",requestOperation"),"every preparation request phase uses one immutable correlation operation");
        check(count(service,"generation,current.token)")>=3,"initial, resume, and polling preparation calls pass the intended job token explicitly");
        check(requestBody.indexOf("request_finished")<requestBody.indexOf("apiScope.close()"),"preparation request settlement is logged before scope restoration in finally");
        check(service.contains("\"cancel_failed\",cancelOperation")&&!service.contains("\"cancel_failed\",job==null?null:job.token"),"asynchronous preparation cancellation failure keeps its captured operation identity");

        check(activity.contains("activityDestroyed=true")&&activity.contains("releasePendingSourceGrant()")&&activity.contains("metadataExecutor.shutdownNow()"),"activity teardown still fences callbacks and settles pending grants and work");
        check(service.contains("activeSourceQueries")&&service.contains("query.cancel()")&&service.contains("activeSourceQueries.remove(cancellation)"),"source query cancellation remains registered, teardown-owned, and settled");
        int inspect=service.indexOf("private SourceReadability inspectSourceRoot");
        int retry=service.indexOf("private void retrySourceCleanupPersistence",inspect);
        String inspectBody=service.substring(inspect,retry);
        check(inspectBody.contains("CancellationSignal cancellation")&&inspectBody.contains("null,null,null,cancellation")&&inspectBody.contains("provider_query_canceled"),"periodic source readability query receives a service-owned cancellation signal");
        int verifyHealth=service.indexOf("private void verifySourceReadabilityAsync",retry);
        int parseQuery=service.indexOf("private Map<String,String> parseQuery",verifyHealth);
        String verifyHealthBody=service.substring(verifyHealth,parseQuery);
        int registered=verifyHealthBody.indexOf("activeSourceQueries.add(cancellation)");
        int postRegistrationCheck=verifyHealthBody.indexOf("serviceDestroyed||!Objects.equals(sourceTree,expected)",registered);
        check(registered>=0&&postRegistrationCheck>registered&&verifyHealthBody.contains("activeSourceQueries.remove(cancellation)"),"source health registers before rechecking teardown or replacement and always settles its handle");
        int closeSource=service.indexOf("private void closeActiveSourceRequests");
        int sendCurrent=service.indexOf("public void sendCurrent",closeSource);
        check(service.substring(closeSource,sendCurrent).contains("cancel(43)"),"source replacement and service teardown deterministically remove the streaming notification");
        check(service.contains("sourceCleanupPersistenceHealthy")&&service.contains("retrySourceCleanupPersistence()")&&service.contains("getRestartStateWarning()"),"source and restart persistence health remain retryable and user-visible");
        check(service.contains("shouldAlertTerminal(kind)")&&service.contains("ACTION_PAUSE")&&service.contains("ACTION_RESUME")&&service.contains("ACTION_CANCEL"),"notification alert dedup and phase actions remain present");
        int resumeValidation=service.indexOf("private boolean validateOriginalResumeSource");
        int resume=service.indexOf("public boolean resumeCurrent",resumeValidation);
        int control=service.indexOf("sendTransferControl(current,\"resume\")",resume);
        String validationBody=service.substring(resumeValidation,resume);
        check(resumeValidation>0&&resume>resumeValidation&&control>resume,"resume has a dedicated source-admission boundary before signaling the receiver");
        check(validationBody.contains("if(preparation!=null)return true")&&validationBody.contains("selectedReadable(current.uri)"),"prepared-copy resume bypasses phone media while original resume proves provider readability");
        check(validationBody.contains("MediaSnapshotPolicy.knownLengthMatches")&&validationBody.contains("MediaSnapshotPolicy.versionStillMatches")&&validationBody.contains("failSelectedSnapshot(current,\"resume_snapshot\""),"original resume rejects known size or version changes before leaving paused state");
        check(service.substring(resume,control).contains("if(!validateOriginalResumeSource(current))return false"),"receiver resume control cannot precede original source revalidation");
        int snapshotFailure=service.indexOf("private void failSelectedSnapshot(Job current");
        int asyncSnapshotFailure=service.indexOf("private void failSelectedSnapshotAsync",snapshotFailure);
        String snapshotFailureBody=service.substring(snapshotFailure,asyncSnapshotFailure);
        check(snapshotFailureBody.contains("fenceTerminalTransfer(current,\"selected_snapshot_\"+phase,true)"),"resume snapshot failure clears pause/recovery state and promptly closes sibling range requests through the common terminal fence");
        check(activity.contains("LogStore.structured")&&service.contains("LogStore.context(requestId,\"http_request\"")&&service.contains("\"queue\",\"next_promoted\"")&&service.contains("\"transfer\",\"terminal_fenced\"")&&service.contains("\"source\",\"source_shared\""),"UI, HTTP, queue, transfer, and source boundaries remain instrumented");
        check(transport.contains("target=")&&transport.contains("targets=")&&policy.contains("targets?"),"signaling target messages are covered by central target-field redaction");
        check(!activity.contains("android.util.Log")&&!service.contains("android.util.Log")&&!signal.contains("android.util.Log")&&!transport.contains("android.util.Log"),"production call sites remain centralized through LogStore");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited stale device paths remain absent");

        System.out.println("Cycle6Loop3DiscrepancySourceTest passed: "+assertions+" assertions");
    }
}
