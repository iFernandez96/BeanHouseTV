package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle4Loop1ParitySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);

        int setSource=service.indexOf("public boolean setSourceTree");
        int setCommit=service.indexOf("boolean committed=editor.commit()",setSource);
        int setMutation=service.indexOf("sourceTree=tree",setSource);
        check(setSource>=0&&setCommit>setSource&&setMutation>setCommit,"source replacement commits before changing live sharing state");
        int setFailure=service.indexOf("if(!committed)",setCommit);
        check(setFailure>setCommit&&service.indexOf("return false",setFailure)<setMutation&&service.contains("retained the last durable shared-folder state"),"failed source replacement retains the prior durable state");
        check(service.contains("source_change_rejected")&&service.contains("wasLastSourceSelectionApplied"),"rejected source grant is reconciled and application result is observable");

        int clearSource=service.indexOf("public boolean clearSourceTree");
        int clearCommit=service.indexOf(".commit()",clearSource);
        int clearMutation=service.indexOf("sourceTree=null",clearSource);
        check(clearSource>=0&&clearCommit>clearSource&&clearMutation>clearCommit,"source close commits before withdrawing the live folder");
        check(service.indexOf("return false",clearCommit)<clearMutation&&service.contains("retained the shared folder and its URI reference"),"failed source close leaves sharing and durable URI ownership intact");
        check(activity.contains("The saved folder could not be closed; it remains shared")&&activity.contains("The library folder could not be changed; the previous shared folder was kept"),"source commit failures have honest visible feedback");
        int pending=activity.indexOf("if(pendingSourceTree!=null)");
        check(pending>=0&&activity.indexOf("wasLastSourceSelectionApplied()",pending)>pending&&activity.indexOf("Toast.makeText",pending)>pending,"deferred pre-bind folder selection reports the same atomic result");

        check(service.contains("retainedQueueUris")&&service.contains("references.addAll(retainedQueueUris)"),"uncertain queue snapshot URIs remain part of durable grant ownership");
        check(service.contains("permission_release_deferred")&&service.contains("releaseQueueCandidate")&&service.contains("releaseQueueCandidates"),"queue release is deferred with diagnostics while either snapshot is unhealthy");
        check(service.contains("releaseQueueCandidates(replaced,\"selection_replaced\")")&&service.contains("releaseQueueCandidates(removed,\"queue_cleared\")"),"selection replacement and queue clear use uncertainty-aware release");
        check(service.contains("releaseQueueCandidate(removed,\"queue_item_removed\")")&&service.contains("releaseQueueCandidate(previous==null?null:previous.uri,\"queue_advanced\")"),"remove and advance use uncertainty-aware release");
        check(service.contains("if(durable)reconcileRetainedQueueUris(\"queue_state_recovered\")")&&service.contains("if(!transferStatePersistenceHealthy||!batchStatePersistenceHealthy)return"),"deferred grants reconcile only after both durable snapshots recover");
        int reconcile=service.indexOf("private void reconcileRetainedQueueUris");
        check(reconcile>=0&&service.indexOf("retainedQueueUris.clear()",reconcile)<service.indexOf("releasePersistedCandidates(candidates,reason)",reconcile),"reconciliation removes provisional ownership before evaluating current references");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle4Loop1ParitySourceTest passed: "+assertions+" assertions");
    }
}
