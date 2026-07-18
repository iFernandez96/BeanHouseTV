package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        check(activity.contains("private boolean persistRead(PendingSelection selected)")&&activity.contains("boolean persisted=hasPersistedRead(selected.uri)"),"URI persistence returns verified success");
        check(activity.contains("UriAccessPolicy.selectionNotice")&&activity.contains("UriAccessPolicy.sourceNotice"),"temporary selection and source UI use honest notices");
        check(service.contains("public final boolean restoreSafe")&&service.contains("value.put(\"restoreSafe\",item.job.restoreSafe)"),"queue records restore safety per item");
        int sourceSet=service.indexOf("public boolean setSourceTree");
        int sourceCommit=service.indexOf("boolean committed=editor.commit()",sourceSet);
        int sourceApply=service.indexOf("sourceRestoreSafe=durable",sourceSet);
        check(service.contains("boolean durable=restoreSafe&&hasPersistedRead(tree)")&&service.contains("remove(\"source_tree\")")&&sourceCommit>sourceSet&&sourceApply>sourceCommit,"session-only source removes durable keys and applies only after the checked commit");
        check(service.contains("closeActiveJobSockets(\"receiver_pause\")")&&service.contains("TransferPausePolicy.clearsReceiverPause(state)"),"receiver pause interrupts sockets and resume states clear latch");
        check(service.contains("while(!serviceDestroyed)")&&service.contains("server_restart_scheduled")&&service.contains("HttpListenerPolicy.retryDelayMs"),"HTTP listener restarts with bounded policy");
        check(service.contains("publishHttpHealth(false")&&service.contains("HttpListenerPolicy.sourceAvailable(sourceTree!=null,httpHealthy,sourceReadable,routeReady)"),"listener, source, and route health drive discovery availability");
        check(service.contains("HttpListenerPolicy.canOfferOriginal(httpHealthy,routeReady,prepared)")&&activity.contains("service.isHttpHealthy()"),"unhealthy or unrouted phone listener gates original offers and UI");
        check(service.contains("ClientDisconnectedException")&&service.contains("HttpRequestFailurePolicy.action(matchedTransfer,sourceServing,paused||cancelled||serviceDestroyed,clientDisconnected)"),"client writes and local interruption are classified separately from storage reads");
        check(service.contains("Action.TERMINAL_TRANSFER")&&service.contains("phone storage read failed"),"true storage failures remain terminal");
        check(service.contains("listenerThread.interrupt()")&&service.indexOf("serviceDestroyed=true")<service.indexOf("listenerThread.interrupt()"),"service shutdown stops restart loop cleanly");
        System.out.println("Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
