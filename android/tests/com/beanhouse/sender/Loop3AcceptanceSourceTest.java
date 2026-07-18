package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Loop3AcceptanceSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(activity.contains("SupportedMediaTypes.supports(name,mime)")&&activity.indexOf("SupportedMediaTypes.supports(name,mime)")<activity.indexOf("boolean restoreSafe=persistRead(selected)"),"runtime selection is validated before a grant is persisted");
        check(activity.contains("queuePendingSelections")&&!activity.contains("pendingBatch.clear();pendingBatch.addAll(selections)"),"shares arriving before binding append without overwriting earlier intake");
        check(activity.contains("service.isServingRouteReady()")&&activity.contains("Waiting for an IPv4 serving route"),"UI disables delivery with actionable route guidance");
        check(service.contains("uniqueBatchInputs(inputs,append)")&&service.contains("BatchInputPolicy.newUniqueIndices(existing,incoming)"),"service is the authority for ordered URI deduplication");
        check(service.contains("batch_duplicates_ignored")&&service.contains("if(accepted.isEmpty())return job"),"all-duplicate appends are observable no-ops");
        check(service.contains("offer_deferred_no_route")&&service.contains("fingerprint_deferred_no_route")&&service.contains("offer_blocked_no_route"),"all original-offer stages fail closed without an IPv4 route");
        check(service.contains("HttpListenerPolicy.canStartPreparation(httpHealthy,isServingRouteReady())")&&service.contains("preparation_deferred_no_route"),"desktop preparation never receives a loopback-only source");
        check(service.contains("invalidateOriginalTransferRoute(previousAddress,nextAddress)")&&service.contains("active_transfer_route_invalidated")&&service.contains("closeActiveJobSockets(\"network_route_changed\")"),"an active original transfer becomes explicitly retryable when its advertised route changes");
        check(service.contains("preparation!=null||preparing||hashingOffer||preflightGate.isAwaiting()"),"route invalidation does not cancel desktop-hosted output or pre-offer phases");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Loop3AcceptanceSourceTest passed: "+assertions+" assertions");
    }
}
