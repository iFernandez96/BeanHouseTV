package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle6Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=read(args[0],"src/com/beanhouse/sender/TransferService.java");
        String activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java");
        String logs=read(args[0],"src/com/beanhouse/sender/LogStore.java");

        int pending=activity.indexOf("private void releasePendingSourceGrant()");
        int pendingEnd=activity.indexOf("private void retainPendingSourceGrant",pending);
        String pendingBody=activity.substring(pending,pendingEnd);
        check(pending>0&&pendingEnd>pending,"activity owns an explicit pending-folder grant settlement path");
        check(pendingBody.contains("Uri pending=pendingSourceTree")&&pendingBody.contains("boolean persisted=pendingSourceRestoreSafe"),"pending URI and persistence ownership are captured together");
        check(pendingBody.contains("pendingSourceTree=null")&&pendingBody.contains("pendingSourceRestoreSafe=false"),"pending ownership is cleared before external release work");
        check(pendingBody.contains("if(pending==null||!persisted)return"),"session-only or already-consumed folders are not over-released");
        check(pendingBody.contains("releasePersistableUriPermission(pending,Intent.FLAG_GRANT_READ_URI_PERMISSION)"),"unconsumed durable folder read permission is released exactly");
        check(activity.contains("private void retainPendingSourceGrant(Uri tree,boolean persisted)")&&activity.contains("if(pendingSourceTree!=null&&!same)releasePendingSourceGrant()")&&activity.contains("pendingSourceRestoreSafe=persisted||(same&&pendingSourceRestoreSafe)")&&activity.contains("else retainPendingSourceGrant(tree,restoreSafe)"),"replacing a pre-bind folder settles the prior distinct grant without dropping same-URI ownership truth");
        int destroy=activity.lastIndexOf("public void onDestroy()");   // SettingsSection owns the pending-grant settlement (redesign stage 2)
        String destroyBody=activity.substring(destroy);
        check(destroyBody.indexOf("activityDestroyed=true")<destroyBody.indexOf("releasePendingSourceGrant()"),"activity destruction fences callbacks before releasing pending ownership");

        check(logs.contains("private static boolean validDeviceId(String value)")&&logs.contains("UUID.fromString(value).toString().equals(value.toLowerCase(Locale.US))"),"diagnostic device IDs require canonical UUID identity instead of a length heuristic");
        check(logs.contains("if(!validDeviceId(deviceId))")&&logs.contains("identityCorrupt=deviceId!=null"),"missing and corrupt diagnostic identities follow the replacement path explicitly");
        check(logs.contains("device_id_corrupt_replaced")&&logs.contains("deviceIdPersistenceHealthy=preferences.edit().putString(\"device_id\",deviceId).commit()"),"corrupt diagnostic identity replacement is observable and commit-checked");
        check(logs.contains("retryDeviceIdPersistence()")&&logs.contains("device_id_persistence_recovered"),"failed replacement retains same-ID recovery on later flushes");

        int update=service.indexOf("public void updateQueueCompatibility");
        int analysis=service.indexOf("private void analyzeDeliveryQueueInBackground",update);
        String updateBody=service.substring(update,analysis);
        check(updateBody.contains("boolean matched=false")&&updateBody.contains("matched=true"),"background analysis records whether the token is still queue-owned");
        check(updateBody.contains("if(!matched)")&&updateBody.contains("background_compatibility_stale")&&updateBody.indexOf("if(!matched)")<updateBody.lastIndexOf("persistBatchQueue(true)"),"removed-item results return before persistence or UI publication");
        String analysisBody=service.substring(analysis,service.indexOf("private Job nextBackgroundAnalysisJob",analysis));
        check(analysisBody.contains("handler.post(new Runnable()")&&analysisBody.contains("if(!serviceDestroyed){updateQueueCompatibility"),"background inspection applies token-sensitive state only on the serialized main handler");
        check(analysisBody.indexOf("updateQueueCompatibility")<analysisBody.lastIndexOf("backgroundAnalysisRunning=false")&&analysisBody.contains("if(!serviceDestroyed)analyzeDeliveryQueueInBackground()"),"one result settles before the next queue item is selected");
        check(analysisBody.contains("if(!serviceDestroyed&&hasBackgroundAnalysisWork())handler.post"),"work added while an empty scan settles receives a fresh serialized analysis pass");

        check(service.contains("sourceCleanupPersistenceHealthy=true"),"invalid saved source cleanup has explicit health state");
        check(service.contains("Invalid phone library restart state could not be cleared"),"failed corrupt-state cleanup reaches shared visible, spoken, and notification warning feedback");
        int retry=service.indexOf("private void retrySourceCleanupPersistence()");
        int restore=service.indexOf("private void restoreSourceTree()",retry);
        String retryBody=service.substring(retry,restore);
        check(retryBody.contains("sourceTree!=null||serviceDestroyed")&&retryBody.contains("remove(\"source_tree\")")&&retryBody.contains(".commit()"),"cleanup retry is live-service, no-current-source fenced and synchronous");
        check(retryBody.contains("invalid_restart_state_clear_recovered"),"successful cleanup recovery is diagnosable");
        String restoreBody=service.substring(restore,service.indexOf("private void scheduleSourceHealthCheck",restore));
        check(restoreBody.contains("sourceCleanupPersistenceHealthy=preferences.edit()")&&restoreBody.contains("invalid_restart_state_clear_failed"),"invalid restore cleanup captures and reports the actual commit result");
        check(service.contains("private void publishRestartWarningIfChanged(){retrySourceCleanupPersistence();"),"normal source/status publication retries failed cleanup and republishes changed truth");

        check(service.contains("private final Set<CancellationSignal> activeSourceQueries=new HashSet<CancellationSignal>()"),"active provider queries have explicit service-owned cancellation handles");
        int close=service.indexOf("private void closeActiveSourceRequests");
        int send=service.indexOf("public void sendCurrent()",close);
        String closeBody=service.substring(close,send);
        check(closeBody.contains("CancellationSignal[] queries")&&closeBody.contains("query.cancel()")&&closeBody.indexOf("query.cancel()")<closeBody.indexOf("socket.close()"),"folder replacement and teardown cancel provider queries before closing request sockets");
        check(service.contains("requireCurrentSourceRequest(Socket socket,Uri tree)")&&service.contains("serviceDestroyed||socket.isClosed()||!Objects.equals(tree,sourceTree)"),"catalog work rejects teardown, client close, and source replacement at one boundary");
        int children=service.indexOf("private CatalogChildren readCatalogChildren");
        int entry=service.indexOf("private JSONObject catalogEntry",children);
        String childrenBody=service.substring(children,entry);
        check(childrenBody.contains("CancellationSignal cancellation=new CancellationSignal()")&&childrenBody.contains("activeSourceQueries.add(cancellation)")&&childrenBody.contains("activeSourceQueries.remove(cancellation)"),"each catalog provider query registers and settles its cancellation resource");
        check(childrenBody.indexOf("activeSourceQueries.add(cancellation)")<childrenBody.indexOf("requireCurrentSourceRequest(socket,tree)",childrenBody.indexOf("activeSourceQueries.add(cancellation)")),"a query rechecks teardown/source ownership after registration closes the cancellation race");
        check(childrenBody.contains("getContentResolver().query(children")&&childrenBody.contains("cancellation)"),"the provider query receives the registered cancellation signal");
        check(service.contains("while(!folders.isEmpty()")&&service.contains("requireCurrentSourceRequest(socket,tree);String folder")&&service.contains("while(cursor.moveToNext()){requireCurrentSourceRequest(socket,tree)"),"recursive and cursor traversal recheck ownership between bounded units of work");
        check(service.indexOf("closeActiveSourceRequests(\"service_shutdown\")")<service.indexOf("httpWorkers.shutdownNow()"),"teardown cancels source resources before terminating the worker pool");

        int serve=service.indexOf("private void serveTracked(Socket socket,long acceptedAt)");
        int clientError=service.indexOf("private static final class ClientDisconnectedException",serve);
        String serveBody=service.substring(serve,clientError);
        check(serveBody.contains("Job requestTransferJob=null")&&serveBody.contains("requestTransferJob=current")&&serveBody.contains("Job current=matchedTransfer?requestTransferJob:job"),"HTTP failure handling retains the immutable matched job instead of re-reading a replacement job");
        check(serveBody.contains("failSelectedSnapshotAsync(current,\"http_open\"")&&serveBody.contains("failSelectedSnapshotAsync(current,\"http_serve\"")&&serveBody.contains("failSelectedSnapshotAsync(current,\"http_position\""),"provider open, snapshot, and positioning failures cross the serialized async boundary");
        check(serveBody.contains("if(action==HttpRequestFailurePolicy.Action.TERMINAL_TRANSFER)failHttpStorageAsync(current)"),"terminal streaming failures are delegated instead of mutating service state on an HTTP worker");
        int selectedAsync=service.indexOf("private void failSelectedSnapshotAsync");
        int storageAsync=service.indexOf("private void failHttpStorageAsync",selectedAsync);
        int servingAsync=service.indexOf("private void publishTransferServingAsync",storageAsync);
        int rate=service.indexOf("private String sendingMessage",servingAsync);
        String selectedBody=service.substring(selectedAsync,storageAsync),storageBody=service.substring(storageAsync,servingAsync),servingBody=service.substring(servingAsync,rate);
        check(selectedBody.contains("handler.post(new Runnable()")&&selectedBody.contains("serviceDestroyed||expected==null||expected!=job||!status.active||expected.token.equals(cancelledToken)"),"selected-provider terminal publication is main-serialized and rejects teardown, replacement, cancellation, and prior terminal state");
        check(storageBody.contains("handler.post(new Runnable()")&&storageBody.contains("serviceDestroyed||expected==null||expected!=job||!status.active||expected.token.equals(cancelledToken)"),"stream-failure terminal publication has the same authoritative identity fence");
        check(servingBody.contains("handler.post(new Runnable()")&&servingBody.contains("expected!=job")&&servingBody.contains("expected.token.equals(cancelledToken)||paused"),"initial serving feedback cannot revive a replaced, canceled, paused, or destroyed transfer");
        int progress=service.indexOf("private void onServedChunk");
        int history=service.indexOf("private void loadHistory",progress);
        String progressBody=service.substring(progress,history);
        check(progressBody.contains("handler.post(new Runnable()")&&progressBody.contains("current!=job||!status.active||current.token.equals(cancelledToken)")&&progressBody.contains("if(received<before.received)return"),"worker progress publication is main-serialized, identity-fenced, and monotonic");

        check(service.contains("final int generation=++signalGeneration")&&service.contains("if(isCurrentSignalGeneration(generation))"),"existing signaling replacement generation fence remains intact");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");

        System.out.println("Cycle6Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
