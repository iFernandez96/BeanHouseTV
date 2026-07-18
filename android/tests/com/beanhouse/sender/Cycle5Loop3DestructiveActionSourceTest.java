package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle5Loop3DestructiveActionSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java");
        String service=read(args[0],"src/com/beanhouse/sender/TransferService.java");

        int confirm=activity.indexOf("private void confirmDestructiveAction(");
        int helperEnd=activity.indexOf("void onActivityResult",confirm);
        String helper=activity.substring(confirm,helperEnd);
        check(confirm>0,"one shared destructive-action confirmation helper exists");
        check(helper.contains(".setTitle(title)")&&helper.contains(".setMessage(detail+\" This cannot be undone.\")"),"confirmation names the action and explains irreversibility");
        check(helper.contains(".setNegativeButton(\"Keep\",null)"),"safe choice is explicit and non-destructive");
        check(helper.contains(".setPositiveButton(confirmLabel"),"destructive choice is explicit rather than a generic OK");
        check(helper.contains("if(!activityDestroyed&&action!=null)action.run()"),"destroyed activities cannot execute a retained dialog action");

        int listeners=activity.indexOf("send.setOnClickListener");
        int lifecycle=activity.indexOf("return scroll;",listeners);
        // The queue/history destructive flows live on the Cast surface; the shared-library close moved to Settings (redesign stage 2).
        String actions=activity.substring(listeners,lifecycle)+activity.substring(activity.indexOf("private void closeSharedFolder()"),activity.indexOf("private void confirmDestructiveAction(",activity.indexOf("private void closeSharedFolder()")));
        check(actions.contains("confirmDestructiveAction(\"Close phone library?\""),"closing the shared library requires confirmation");
        check(actions.contains("final String sourceSnapshot=service.getSourceSelectionKey()"),"shared-folder confirmation captures exact source identity");
        check(actions.contains("if(!sourceSnapshot.equals(service.getSourceSelectionKey()))"),"replacement source is protected from a stale confirmation");
        check(actions.indexOf("confirmDestructiveAction(\"Close phone library?\"")<actions.indexOf("boolean saved=service.clearSourceTree()"),"source access is revoked only inside the confirmed action");

        check(actions.contains("confirmDestructiveAction(title,detail,\"Clear\""),"queue clearing requires a contextual confirmation");
        check(actions.contains("final String snapshot=queueDestructiveSnapshot()"),"queue confirmation captures current attempt order and active state");
        check(actions.contains("if(!snapshot.equals(queueDestructiveSnapshot()))"),"new or reordered queue content survives a stale dialog");
        check(actions.indexOf("confirmDestructiveAction(title,detail,\"Clear\"")<actions.indexOf("service.clearQueue()"),"queue mutation occurs only after confirmation");
        check(actions.contains("The active delivery will continue"),"active clear explains that only waiting items are removed");

        check(actions.contains("confirmDestructiveAction(\"Clear delivery history?\""),"history clearing requires confirmation");
        check(actions.contains("final String snapshot=historyDestructiveSnapshot()"),"history confirmation captures the exact visible ledger");
        check(actions.contains("if(!snapshot.equals(historyDestructiveSnapshot()))"),"new terminal outcomes survive a stale history dialog");
        check(actions.indexOf("confirmDestructiveAction(\"Clear delivery history?\"")<actions.indexOf("boolean saved=service.clearHistory()"),"history mutation occurs only after confirmation");

        check(helper.contains("service.getStatus().active?\"active\":\"idle\"")&&helper.contains("entry.job.token"),"queue snapshot distinguishes an active delivery and exact ordered attempt tokens");
        check(helper.contains("appendSnapshotField(value,entry.name)")&&helper.contains("appendSnapshotField(value,entry.outcome)"),"history snapshot uses unambiguous length-prefixed user fields");
        check(service.contains("public String getSourceSelectionKey(){Uri current=sourceTree;return current==null?\"\":current.toString();}"),"activity compares the exact selected tree URI rather than an ambiguous display name");

        check(!activity.contains("192.0.2.68")&&!activity.contains("Runtime.getRuntime().exec(\"adb"),"offline source remains free of device-control paths");
        System.out.println("Cycle5Loop3DestructiveActionSourceTest passed: "+assertions+" assertions");
    }
}
