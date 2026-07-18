package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle4Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);

        int combined=service.indexOf("private void persistStateAndBatch");
        int transferLock=service.indexOf("synchronized(transferPersistenceLock)",combined);
        int batchLock=service.indexOf("synchronized(batchPersistenceLock)",transferLock);
        int editor=service.indexOf("SharedPreferences.Editor editor=preferences.edit()",batchLock);
        int appendTransfer=service.indexOf("appendTransferSnapshot(editor)",editor);
        int appendBatch=service.indexOf("appendBatchSnapshot(editor)",appendTransfer);
        int commit=service.indexOf("editor.commit()",appendBatch);
        check(combined>=0&&transferLock>combined&&batchLock>transferLock,"combined restart snapshot has a fixed transfer-to-batch lock order");
        check(editor>batchLock&&appendTransfer>editor&&appendBatch>appendTransfer&&commit>appendBatch,"one editor captures transfer then batch before one commit");
        check(service.indexOf("transferStatePersistenceHealthy=committed",commit)>commit&&service.indexOf("batchStatePersistenceHealthy=committed",commit)>commit,"one commit result governs both persistence health flags");
        check(service.indexOf("reconcileRetainedQueueUris(\"combined_state_recovered\")",commit)>commit,"deferred URI grants reconcile only after the combined durable snapshot");

        int notify=service.indexOf("private void notifyStatus(boolean durable)");
        int notifyEnd=service.indexOf("private void notifyQueueChanged",notify);
        String notifyBody=service.substring(notify,notifyEnd);
        check(notifyBody.contains("persistStateAndBatch(durable)")&&!notifyBody.contains("persistState(durable)")&&!notifyBody.contains("persistBatchQueue(durable)"),"status transitions cannot split current and waiting snapshots");

        int renew=service.indexOf("private Job renewTerminalAttempt");
        int install=service.indexOf("private void installCurrent",renew);
        String renewBody=service.substring(renew,install);
        check(renewBody.contains("persistStateAndBatch(true)")&&!renewBody.contains("persistState(true);persistBatchQueue(true)"),"fresh retry identity is persisted with its queue atomically");

        int clear=service.indexOf("public void clearQueue");
        int clearEnd=service.indexOf("public boolean isBatchMode",clear);
        String clearBody=service.substring(clear,clearEnd);
        check(clearBody.contains("notifyStatus(true)")&&!clearBody.contains("clearTransferPreferences(true)")&&!clearBody.contains("persistBatchQueue(true)"),"queue clear has no earlier partial transfer or batch commit");

        int promote=service.indexOf("private boolean promoteNext(String reason,boolean allowAutoStart)");
        int advance=service.indexOf("private void advanceAfterTerminal",promote);
        String promoteBody=service.substring(promote,advance);
        check(promoteBody.contains("notifyStatus(true)")&&!promoteBody.contains("persistState(true)")&&!promoteBody.contains("persistBatchQueue(true)")&&!promoteBody.contains("clearTransferPreferences(true)"),"current promotion and removal use only the combined snapshot boundary");

        int batchAppend=service.indexOf("private boolean appendBatchSnapshot");
        int restore=service.indexOf("private void restoreBatchQueue",batchAppend);
        check(service.indexOf("synchronized(queueLock)",batchAppend)>batchAppend&&service.indexOf("synchronized(queueLock)",batchAppend)<restore,"waiting entries are captured under the queue lock");
        int transferAppend=service.indexOf("private boolean appendTransferSnapshot");
        int transferRemove=service.indexOf("private void removeTransferSnapshot",transferAppend);
        check(service.indexOf("servedProgressSnapshot(current.size)",transferAppend)>transferAppend&&service.indexOf("servedProgressSnapshot(current.size)",transferAppend)<transferRemove,"current progress is captured through its atomic range snapshot");
        check(service.indexOf("boolean originalTransfer=preparation==null&&!preparing,transientPreparation=preparing||hashingOffer||preflightGate.isAwaiting()",transferAppend)>transferAppend,"pre-response compatible-copy preparation cannot restore as a phantom active original transfer");
        check(service.contains("synchronized(batchPersistenceLock){persistBatchQueueLocked(durable);}")&&service.contains("synchronized(transferPersistenceLock){persistStateLocked(durable);}"),"isolated per-domain updates retain their serialized persistence APIs");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");

        System.out.println("Cycle4Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
