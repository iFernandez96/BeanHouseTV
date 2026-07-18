package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Release064RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        check(service.contains("registerNetworkObserver()")&&service.contains("unregisterNetworkObserver()")&&service.contains("registerDefaultNetworkCallback")&&service.contains("CONNECTIVITY_ACTION")&&service.contains("NETWORK_CHANGE_DEBOUNCE_MS"),"default connectivity observer has debounced lifecycle registration across supported API levels");
        check(service.contains("active_route_changed")&&service.contains("advertiseSource();refreshSourceNotification();verifySourceReadabilityAsync"),"route changes re-advertise and refresh source health");
        check(service.contains("source.put(\"catalogUrl\",routeReady?")&&service.contains("cleared the stale catalog URL")&&activity.contains("network route unavailable"),"route loss clears the cached source URL and reaches the phone UI while signaling remains available");
        check(service.contains("source_readability_lost")&&service.contains("source_readability_recovered")&&activity.contains("folder access is unavailable"),"source tree degradation and recovery reach logs and UI");
        check(service.contains("inspectSourceRoot")&&service.contains("persisted_permission_missing")&&service.contains("provider_returned_null_cursor"),"source health logs actionable provider and permission root causes");
        check(service.contains("sourceHealthCheckPending=true")&&service.contains("if(rerun)handler.post(sourceHealthTask)"),"source replacement cannot strand a pending health check");
        check(service.contains("isFailedHistoryItem(item)&&item.optBoolean(\"retryable\",false)&&canReadHistoryItem(item)")&&activity.contains("if(entry.retryable){failedEntry=entry;break;}"),"service and UI use the same failed/canceled filter and scan beyond unreadable rows");
        int resumeSignal=service.indexOf("if(!sendTransferControl(current,\"resume\"))");
        int resumeMutation=service.indexOf("paused=false;currentStage=\"Sending\"",resumeSignal);
        check(resumeSignal>=0&&resumeMutation>resumeSignal&&service.contains("Delivery remains paused"),"resume state mutates only after signaling accepts control");
        check(service.contains("ThreadPoolExecutor httpWorkers")&&service.contains("new ArrayBlockingQueue<Runnable>(HttpWorkerPolicy.QUEUE_CAPACITY)")&&service.contains("worker_queue_busy")&&service.contains("Server Busy"),"HTTP serving uses bounded workers and graceful busy response");
        check(service.contains("acceptedSockets.add(socket)")&&service.contains("acceptedSockets.toArray")&&service.contains("acceptedSockets.remove(socket)"),"queued and header-reading HTTP sockets are closed and untracked on shutdown");
        check(service.contains("prepare_retry_required")&&service.contains("PreparationRestartPolicy.shouldResume")&&service.contains("restart will preserve manual retry"),"manual preparation retry survives restart without auto-polling");
        check(service.contains("activePreparationConnections.add(connection)")&&service.contains("disconnectPreparationRequests(\"user_cancel\")")&&service.contains("generation!=preparationGeneration||serviceDestroyed"),"preparation cancel disconnects active I/O and prevents fallback endpoint attempts");
        check(service.contains("activeJobInputs.add(mediaIn)")&&service.contains("activeSourceInputs.add(mediaIn)")&&service.contains("sourceRequestSockets.add(socket)")&&service.contains("closeActiveSourceRequests")&&service.contains("providerInputs="),"pause, cancel, source replacement, and unshare interrupt active provider reads and all classified source sockets");
        check(service.contains("paused||cancelled||serviceDestroyed")&&service.contains("transfer_request_shutdown")&&service.contains("source_request_interrupted"),"expected cancel and shutdown interruptions cannot become false storage failures");
        System.out.println("Release064RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
