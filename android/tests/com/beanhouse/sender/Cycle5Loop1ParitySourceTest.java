package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle5Loop1ParitySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String policy=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/NotificationStatePolicy.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);

        check(policy.contains("enum Kind { IDLE, ACTIVE, PAUSED, COMPLETE, CANCELED, FAILURE }"),"cancellation is a first-class notification state");
        check(policy.contains("if(\"Canceled\".equalsIgnoreCase(value))return Kind.CANCELED"),"canceled transfer stages classify distinctly from idle");
        check(policy.contains("if(kind==Kind.CANCELED)return \"Delivery canceled • \"+safe"),"canceled notification title is explicit and names the film");
        check(policy.contains("kind==Kind.COMPLETE||kind==Kind.CANCELED||kind==Kind.FAILURE"),"terminal behavior includes completion, cancellation, and failure");
        check(policy.contains("return kind==Kind.ACTIVE||kind==Kind.PAUSED"),"canceled notifications are dismissible rather than ongoing");

        int notification=service.indexOf("private Notification notification");
        int stream=service.indexOf("private Notification streamNotification",notification);
        String builder=service.substring(notification,stream);
        check(builder.contains("NotificationStatePolicy.terminal(kind)?Notification.CATEGORY_STATUS"),"cancellation uses a terminal status category");
        check(builder.contains("setAutoCancel(NotificationStatePolicy.terminal(kind))"),"all terminal notifications auto-cancel when opened");
        check(builder.contains("setOnlyAlertOnce(!alertTerminal)"),"builder distinguishes a new terminal alert from a quiet terminal refresh");

        int notify=service.indexOf("private void notifyStatus(boolean durable)");
        int next=service.indexOf("private void notifyQueueChanged",notify);
        int title=service.indexOf("private String statusNotificationTitle"),workers=service.indexOf("private static ThreadPoolExecutor createHttpWorkers",title);
        check(service.substring(title,workers).contains("NotificationStatePolicy.terminal(kind)||kind==NotificationStatePolicy.Kind.PAUSED")&&service.substring(notify,next).contains("statusNotificationTitle(kind)"),"status publishing chooses the shared terminal title for cancellation");
        check(service.substring(notify,next).contains("boolean alertTerminal=shouldAlertTerminal(kind)")&&service.substring(notify,next).contains("status.active,alertTerminal"),"status publishing carries terminal-transition alert identity into the builder");
        int alert=service.indexOf("private synchronized boolean shouldAlertTerminal");
        int refresh=service.indexOf("private void refreshSourceNotification",alert);
        check(alert>0&&service.substring(alert,refresh).contains("kind.name()+\"|\"+")&&service.substring(alert,refresh).contains("key.equals(lastTerminalNotificationKey)"),"repeated terminal refreshes are quiet while a new kind or transfer may alert");
        check(service.substring(refresh,service.indexOf("public void cancelCurrent",refresh)).contains("NotificationStatePolicy.terminal(NotificationStatePolicy.classify(status.active,paused,currentStage))"),"source health cannot overwrite an inactive terminal notification");
        check(service.contains("currentStage=\"Canceled\"")&&service.contains("fenceTerminalTransfer(job,\"preparation_user_canceled\",true)"),"delivery and preparation cancellation paths feed the distinct terminal state");

        check(service.contains("fenceTerminalTransfer(current,\"preflight_signaling_failed\",true);currentStage=\"Failed\"")&&service.contains("fenceTerminalTransfer(current,\"fingerprint_signaling_lost\",true);currentStage=\"Failed\""),"preflight and fingerprint signaling loss publish failure rather than stale admission stages");
        check(service.contains("fenceTerminalTransfer(current,\"fingerprint_deferred_no_route\",true);currentStage=\"Failed\"")&&service.contains("fenceTerminalTransfer(current,\"fingerprint_deferred_unhealthy\",true);currentStage=\"Failed\""),"route and listener loss after admission publish terminal failure");
        check(service.contains("fenceTerminalTransfer(current,routeReady?\"offer_blocked_unhealthy\":\"offer_blocked_no_route\",true);currentStage=\"Failed\"")&&service.contains("fenceTerminalTransfer(current,\"offer_route_changed\",true);currentStage=\"Failed\""),"offer publication fencing carries a failure notification state");
        check(service.contains("fenceTerminalTransfer(job,\"preflight_signaling_interrupted\",true);currentStage=\"Failed\"")&&service.contains("fenceTerminalTransfer(current,\"signaling_interrupted\",true);currentStage=\"Failed\""),"disconnect recovery cannot leave a retry-required attempt classified as idle");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");

        System.out.println("Cycle5Loop1ParitySourceTest passed: "+assertions+" assertions");
    }
}
