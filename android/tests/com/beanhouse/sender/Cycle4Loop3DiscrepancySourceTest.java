package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle4Loop3DiscrepancySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);

        int cancel=service.indexOf("private void cancelPreparation()");
        int captured=service.indexOf("final PreparationState current=preparation",cancel);
        int capturedHost=service.indexOf("final String currentHost=preparationHost",captured);
        int generation=service.indexOf("++preparationGeneration",capturedHost);
        int fence=service.indexOf("fenceTerminalTransfer(job,\"preparation_user_canceled\",true)",generation);
        int disconnect=service.indexOf("disconnectPreparationRequests(\"user_cancel\")",fence);
        int clear=service.indexOf("clearPreparationState(true)",disconnect);
        int status=service.indexOf("status=new Status(false,0,100,\"Preparation canceled",clear);
        int publish=service.indexOf("notifyStatus(true)",status);
        int remote=service.indexOf("prepareRequest(\"DELETE\"",publish);
        check(cancel>=0&&captured>cancel&&capturedHost>captured&&generation>capturedHost,"cancellation snapshots the remote job and its owning endpoint before fencing the generation");
        check(fence>generation&&disconnect>fence,"attempt and active preparation I/O are fenced before local state withdrawal");
        check(clear>disconnect&&status>clear&&publish>status,"restart state is durably cleared before canceled feedback is published");
        check(remote>publish,"remote DELETE is best-effort cleanup after the local cancellation transaction");
        check(service.indexOf("null,currentHost,generation",remote)>remote,"remote cleanup targets the captured owning endpoint after live preparation state is cleared");
        int responseFence=service.indexOf("Preparation request canceled after endpoint response",service.indexOf("private JSONObject prepareRequest"));
        int hostPublish=service.indexOf("preparationHost=host",responseFence);
        check(responseFence>0&&hostPublish>responseFence,"a stale cleanup response cannot overwrite the endpoint of a newer preparation generation");
        check(service.indexOf("if(current==null||current.id.length()==0)",clear)>clear,"the captured remote identity remains usable after local preparation is cleared");
        int retryClear=service.indexOf("if(generation==preparationGeneration){clearPreparationState(true)",remote);
        check(retryClear>remote,"remote completion retries the durable clear without overwriting a newer generation");
        check(service.indexOf("notifyStatus(true);notifyQueueChanged()",retryClear)>retryClear,"successful retry refreshes any stale preparation-persistence warning");
        check(service.indexOf("String id=preferences.getString(\"prepare_id\",null);if(id==null)return",service.indexOf("private void restorePreparation"))>0,"restart cannot resume preparation after the immediate durable clear");

        int replace=service.indexOf("public Job setJob(Uri uri,String name,long size,boolean restoreSafe)");
        int replaceCancel=service.indexOf("else if(preparing)cancelPreparation()",replace);
        int replaceInstall=service.indexOf("installCurrent(selected",replace);
        check(replaceCancel>replace&&replaceInstall>replaceCancel,"selection replacement clears canceled preparation before installing the next job");
        check(service.contains("persistStateAndBatch(durable)")&&service.contains("preparation==null&&!preparing"),"prior atomic restart and transient preparation protections remain present");
        check(service.contains("state_clear_commit_failed")&&service.contains("Preparation restart state could not be saved"),"local clear failure remains visible in diagnostics and user state");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");

        System.out.println("Cycle4Loop3DiscrepancySourceTest passed: "+assertions+" assertions");
    }
}
