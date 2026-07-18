package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle3Loop3DiscrepancySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String signal=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SignalClient.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        // The RFC6455 transport was extracted verbatim into WebSocketConnection; SignalClient is now a thin handshake subclass.
        String transport=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/WebSocketConnection.java")),StandardCharsets.UTF_8);

        check(transport.contains("WRITER_QUEUE_CAPACITY=64"),"signaling writer has an explicit finite capacity");
        check(transport.contains("new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<Runnable>(WRITER_QUEUE_CAPACITY)")&&transport.contains("new ThreadPoolExecutor.AbortPolicy()"),"signaling writes use one bounded rejecting worker");
        check(transport.contains("writer.getQueue().clear()")&&transport.contains("stale_writes_discarded"),"closed connection epochs discard queued stale writes");

        int sourceRoute=service.indexOf("if(route==HttpRoute.Kind.MEDIA)");
        int sourcePosition=service.indexOf("mediaIn=openAt(asset,start)",sourceRoute);
        int sourceHeaders=service.indexOf("writeMediaHeaders(out,partial",sourceRoute);
        check(sourceRoute>=0&&sourcePosition>sourceRoute&&sourceHeaders>sourcePosition,"source media positions provider bytes before 200/206 headers");
        check(service.indexOf("activeSourceInputs.add(mediaIn)",sourcePosition)<sourceHeaders,"positioned source input is cancellation-tracked before success headers");
        int transferRoute=service.indexOf("matchedTransfer=true;");
        int transferPosition=service.indexOf("mediaIn=openAt(asset,start)",transferRoute);
        int transferHeaders=service.indexOf("writeTransferHeaders(out,partial",transferRoute);
        check(transferRoute>=0&&transferPosition>transferRoute&&transferHeaders>transferPosition,"selected transfer positions requested range before 200/206 headers");
        check(service.indexOf("activeJobInputs.add(mediaIn)",transferPosition)<transferHeaders,"positioned transfer input is cancellation-tracked before success headers");

        check(service.contains("requestTransferPreflight(current,ready)")&&service.contains("storagePreflight=true"),"prepared-copy handoff enters receiver storage preflight");
        check(service.contains("preparedOutput.outputSize")&&service.contains("preparedOutput.outputName")&&service.contains("prepared=\"+(preparedOutput!=null)"),"prepared output name and size drive the preflight request and diagnostics");
        check(service.contains("continueAfterTransferPreflight(current)")&&service.contains("ready.outputUrl,true,ready.outputSha256,ready.outputHashUrl"),"accepted prepared output continues through the captured verified handoff");
        check(service.contains("if(!preflightGate.claimOffer(current.token))")&&!service.contains("if(!prepared&&!preflightGate.claimOffer"),"every original or prepared offer must claim its preflight gate");
        int continuation=service.indexOf("private void continueAfterTransferPreflight");
        int offerMethod=service.indexOf("private void sendOffer",continuation);
        check(!service.substring(continuation,offerMethod).contains("preflightPreparedOutput=null;status=new Status(false,0,ready.outputSize")&&service.contains("if(prepared)preflightPreparedOutput=null"),"prepared identity survives until the offer atomically claims its gate");
        check(service.contains("long rejectedSize=preflightPreparedOutput==null?current.size:preflightPreparedOutput.outputSize"),"prepared preflight rejection reports the output size honestly");

        check(service.contains("if(rows.size()>=MAX_SEARCH_DOCUMENTS){truncated=true;break;}"),"one provider folder is capped before another metadata row is materialized");
        check(service.contains("CatalogChildren")&&service.contains("truncated=children.truncated")&&service.contains("if(children.truncated)truncated=true"),"normal paging and recursive search expose provider truncation");
        check(service.contains("body.put(\"hasMore\",(long)offset+entries.length()<total)")&&!service.contains("entries.length()<total||truncated"),"truncation is explicit without an endless hasMore loop");

        int direct=service.indexOf("public void sendCurrent()");
        int retire=service.indexOf("clearPreparationState(true)",direct);
        int directPreflight=service.indexOf("requestTransferPreflight(current)",direct);
        check(direct>=0&&retire>direct&&directPreflight>retire&&service.contains("prepared_state_retired_for_original"),"choosing original retires prepared state before persistence and preflight");
        check(service.contains("historyPersistenceLock")&&service.contains("synchronized(historyPersistenceLock){synchronized(historyLock)"),"history capture and durable write/clear share one serialization boundary");
        check(service.contains("putString(\"history\",saved.toString()).commit()")&&service.contains("history_commit_failed"),"terminal history uses checked durable persistence with honest failure diagnostics");
        check(service.contains("if(committed)releasePersistedCandidates(removedUris,\"history_trimmed\")"),"grant release follows only a successfully committed history trim");
        check(service.contains("if(!committed)synchronized(historyLock){history.clear();history.addAll(previous);}")&&service.contains("retained the last durable ledger and its URI references"),"failed history record or clear restores the durable in-memory reference set");
        check(activity.contains("The saved ledger could not be cleared; its entries were kept"),"history clear failure gives honest visible feedback");
        check(!service.contains("192.0.2.68")&&!signal.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle3Loop3DiscrepancySourceTest passed: "+assertions+" assertions");
    }
}
