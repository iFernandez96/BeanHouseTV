package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class BackgroundQueueAnalysisSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        check(service.contains("analyzeDeliveryQueueInBackground()"),"foreground service owns queue analysis");
        check(service.contains("\"BeamServiceQueueAnalysis\""),"analysis has a named background worker");
        check(service.contains("restartSignalClient();analyzeDeliveryQueueInBackground()"),"restored queue analysis starts without an Activity");
        check(service.contains("LogStore.i(\"queue\",\"batch_appended\"")&&service.indexOf("analyzeDeliveryQueueInBackground();",service.indexOf("batch_appended"))>0,"active queue append schedules analysis");
        check(service.contains("inspectQueueCompatibility")&&service.contains("MediaCompatibility.evaluate(queueContainer"),"service performs the same conservative track policy");
        check(service.contains("updateQueueCompatibility(selected.token"),"analysis results enter durable queue state");
        check(service.contains("BackgroundQueueAnalysisPolicy.shouldAnalyze(batchMode,currentAnalysisReady)"),"single-item behavior is not broadened");
        check(service.contains("serviceDestroyed=true")&&service.contains("if(selected==null||serviceDestroyed)")&&service.contains("if(!serviceDestroyed){updateQueueCompatibility"),"worker and main-thread publication both stop with service lifecycle");
        check(!activity.contains("BeamQueueAnalysis")&&!activity.contains("analyzeWaitingQueue()"),"waiting analysis no longer depends on Activity lifetime");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits address is absent from production sources");
        System.out.println("BackgroundQueueAnalysisSourceTest passed: "+assertions+" assertions");
    }
}
