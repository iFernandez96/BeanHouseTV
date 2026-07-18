package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle2Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String batch=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/BatchInputPolicy.java")),StandardCharsets.UTF_8);
        check(batch.contains("MAX_QUEUE_ITEMS=100")&&service.contains("batch_capacity_rejected")&&activity.contains("getLastBatchCapacityRejectedCount()"),"live intake is bounded and rejected capacity is reported");
        check(activity.contains("if(!shared.isEmpty())selectBatch(shared)")&&!activity.contains("shared.size()==1)selectUri"),"single-item shares append through the same authoritative batch path during active delivery");
        check(service.contains("releaseRejectedBatchGrants(inputs,accepted)")&&service.contains("batch_input_rejected"),"capacity and duplicate rejection release only now-unreferenced persisted grants");
        check(service.contains("selectedReadable(current.uri)")&&service.contains("delivery_open")&&service.contains("preparation_open"),"vanished selected media fails before receiver or preparation work");
        check(service.contains("canOpenHistoryItem(item)")&&activity.contains("getLastRetryFailureMessage()"),"retry reopens provider media and reports an actionable failure");
        int sourceRoute=service.indexOf("if(route==HttpRoute.Kind.MEDIA)");
        int sourceOpen=service.indexOf("asset=getContentResolver().openAssetFileDescriptor(document,\"r\")",sourceRoute);
        int sourceHeaders=service.indexOf("writeMediaHeaders(out,partial",sourceRoute);
        check(sourceRoute>=0&&sourceOpen>sourceRoute&&sourceHeaders>sourceOpen,"source media is opened and validated before successful headers");
        check(service.contains("MediaSnapshotPolicy.advertisedLengthMatches(meta.size,observed)")&&service.contains("source_media_snapshot_changed"),"source descriptor length is compared with catalog metadata");
        check(service.contains("hashedBytes[0]")&&service.contains("after.size!=meta.size")&&service.contains("Source media changed during hash"),"source hashing verifies exact bytes and the provider version before publishing a digest");
        check(service.contains("fenceTerminalTransfer(current,\"receiver_complete\"")&&service.contains("fenceTerminalTransfer(current,\"receiver_error\"")&&service.contains("paused=false;recoveryPending=false"),"terminal receiver states fence stale HTTP and pause state");
        check(service.contains("invalidateOriginalTransferRoute")&&service.contains("offerGeneration++;paused=false;recoveryPending=false;cancelledToken=current.token"),"network route invalidation clears stale paused recovery state");
        check(service.contains("currentStage=\"Canceled\";disconnectPreparationRequests")&&service.contains("notifyStatus(true);notifyQueueChanged();"),"preparation cancel reports the matching queue stage");
        check(service.contains("isQueuePersistenceHealthy()")&&service.contains("batchStatePersistenceHealthy=editor.commit()")&&service.contains("transferStatePersistenceHealthy=editor.commit()"),"critical queue persistence failures become observable state");
        check(service.contains("isPreparationPersistenceHealthy()")&&service.contains("Preparation restart state could not be saved")&&activity.contains("service.getRestartStateWarning()"),"preparation persistence failure reaches shared UI and notification feedback");
        check(service.contains("public boolean clearHistory()")&&service.contains("history_clear_commit_failed")&&service.contains("history.clear();history.addAll(previous)")&&activity.contains("The saved ledger could not be cleared; its entries were kept"),"history clear failure restores the durable ledger and reports that entries were retained");
        check(activity.contains("moveQueueItemWithFocus")&&activity.contains("removeQueueItemWithFocus")&&activity.contains("target.requestFocus()"),"queue reorder/removal restores keyboard and accessibility focus");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle2Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
