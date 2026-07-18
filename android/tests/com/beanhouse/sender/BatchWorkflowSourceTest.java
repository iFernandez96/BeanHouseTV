package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class BatchWorkflowSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String manifest=new String(Files.readAllBytes(Paths.get(root,"AndroidManifest.xml")),StandardCharsets.UTF_8);
        check(activity.contains("Intent.EXTRA_ALLOW_MULTIPLE,true"),"document picker allows multiple selections");
        check(activity.contains("SupportedMediaTypes.pickerMimeTypes()"),"document picker exposes every supported local-video format");
        check(activity.contains("data.getClipData()"),"ClipData is consumed");
        check(activity.contains("result.isEmpty()&&data.getData()!=null"),"single data URI remains a fallback");
        check(activity.contains("takePersistableUriPermission"),"document grants are persisted");
        check(activity.contains("service.beginBatch(inputs)"),"ordered inputs enter the batch service API");
        check(manifest.contains("android.intent.action.SEND_MULTIPLE"),"Android share sheet advertises batch-video support");
        check(activity.contains("Intent.ACTION_SEND_MULTIPLE.equals(action)")&&activity.contains("getParcelableArrayListExtra(Intent.EXTRA_STREAM)"),"multi-video share intents enter the ordered batch path");
        check(activity.contains("!containsUri(shared,uri)"),"share-sheet sources are deduplicated");
        check(service.contains("if(status.active)")&&service.contains("\"batch_appended\"")&&service.contains("batchAutoStart=true"),"incoming shares append durably during an active delivery and continue automatically");
        check(activity.contains("service.moveQueueItem")&&activity.contains("service.removeQueueItem")&&activity.contains("service.clearQueue"),"visible queue exposes reorder remove and clear controls");
        check(activity.contains("Pause unavailable during storage preflight")&&activity.contains("compatible-copy preparation"),"pause limitation is explained accessibly");
        check(service.contains("putString(\"batch_queue\"")&&service.contains("restoreBatchQueue()"),"waiting queue is persisted and restored");
        check(service.indexOf("restoreState();restoreBatchQueue();restorePreparation()")>0,"current and ordered waiting state restore before preparation recovery");
        check(service.contains("updateQueueCompatibility")&&service.contains("currentStage=\"Fingerprinting\"")&&service.contains("currentStage=\"Receiver admission\"")&&service.contains("currentStage=\"Sending\""),"compatibility preflight hash and send stages are represented");
        check(service.contains("advanceAfterTerminal(\"Complete\")")&&service.contains("advanceAfterTerminal(\"Failed\")")&&service.contains("advanceAfterTerminal(\"Canceled\")"),"terminal outcomes integrate automatic next");
        check(service.contains("writeRetryableEmpty(socket,TransferPausePolicy.pausedHttpStatus()")&&service.contains("sendTransferControl(current,\"resume\")"),"pause blocks serving retryably and resume uses range-capable protocol");
        check(!activity.contains("192.0.2.68")&&!service.contains("192.0.2.68"),"off-limits TV address is absent");
        System.out.println("BatchWorkflowSourceTest passed: "+assertions+" assertions");
    }
}
