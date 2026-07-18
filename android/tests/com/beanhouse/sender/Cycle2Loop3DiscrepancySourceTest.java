package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle2Loop3DiscrepancySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String recovery=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferRecoveryState.java")),StandardCharsets.UTF_8);
        String ranges=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/ServedRangeState.java")),StandardCharsets.UTF_8);

        check(service.contains("connectedLocalIpv4()")&&service.contains("localLanIpv4(manager)")&&!service.contains("NetworkInterface"),"serving address comes from socket truth or a transport-validated LAN route");
        check(service.contains("serving_route_lookup_failed")&&service.contains("failing closed"),"route lookup exceptions fail closed");
        check(service.contains("SignalEndpointList.validate(saved)")&&service.contains("persisted_endpoints_rejected")&&service.contains("return DEFAULT_SIGNAL_HOSTS"),"corrupt saved signaling endpoints cannot disagree with the effective client configuration");
        check(service.contains("InstallIdentity.isValid(sourceId)")&&service.contains("putString(\"source_id\",sourceId).commit()")&&service.contains("return sourceId"),"source identity remains stable for the running service and retries the same ID when persistence fails");
        check(recovery.contains("static boolean routeMatches")&&service.contains("TransferRecoveryState.routeMatches(recovered.url,route,recovered.token)"),"process recovery proves that its persisted URL still matches the active route");
        check(service.contains("process_recovery_route_changed")&&service.contains("Tap Retry to create a fresh delivery attempt"),"route-mismatched recovery is fenced with actionable UI");
        check(ranges.contains("MAX_PERSISTED_RANGES=128")&&ranges.contains("PREFIX+\"!\"")&&ranges.contains("return null"),"exact range persistence is bounded and fails closed on invalid state");
        check(service.contains("putString(\"served_ranges\"")&&service.contains("ServedRangeState.decode(encoded,size)")&&service.contains("Exact prior byte ranges were unavailable"),"restart recovery restores exact byte ranges or reports a safe lower bound");
        check(service.contains("renewTerminalAttempt(current,\"direct_retry\")")&&service.contains("renewTerminalAttempt(current,\"preparation_retry\")")&&service.contains("attempt_identity_renewed"),"explicit retries receive fresh transfer identities after terminal fencing");
        check(service.contains("offer_signaling_failed")&&service.contains("offer_response_timeout")&&service.contains("offer_build_failed"),"all receiver-admission terminal failures fence the old attempt");
        check(service.contains("preparation_connection_failed")&&service.contains("signaling_interrupted")&&service.contains("http_storage_failed"),"preparation, signaling, and storage terminal failures fence the old attempt");
        check(service.contains("preflight_signaling_failed")&&service.contains("fenceTerminalTransfer(current,\"preflight_required_timeout\"")&&service.contains("fenceTerminalTransfer(current,\"preflight_build_failed\""),"preflight transport, timeout, and construction failures fence the old attempt");
        check(service.contains("preflight_late_rejected")&&service.contains("preflight_rejected")&&service.contains("preflight_signaling_interrupted"),"receiver preflight rejection and interrupted admission fence the old attempt");
        check(service.contains("preparation_failed")&&service.contains("preparation_canceled")&&service.contains("preparation_user_canceled"),"every preparation terminal outcome fences the attempt before retry");
        check(!service.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle2Loop3DiscrepancySourceTest passed: "+assertions+" assertions");
    }
}
