package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle5Loop3DiscrepancySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=read(args[0],"src/com/beanhouse/sender/TransferService.java"),activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java");

        int warning=service.indexOf("public String getRestartStateWarning()");
        int next=service.indexOf("private List<BatchInput> uniqueBatchInputs",warning);
        String warningBody=service.substring(warning,next);
        check(warning>0,"one public restart-state warning policy exists for service and UI publication");
        check(warningBody.contains("if(!isQueuePersistenceHealthy())"),"current-transfer and waiting-queue commit health participates in user feedback");
        check(warningBody.contains("Delivery and queue restart state could not be saved"),"combined current/queue failure has explicit actionable copy");
        check(warningBody.contains("if(!preparationPersistenceHealthy)"),"preparation persistence health remains part of the shared warning");
        check(warningBody.contains("Preparation restart state could not be saved"),"preparation failure retains its distinct copy");
        check(!service.contains("lastRestartStateWarning"),"warning is derived from current health rather than cached after recovery");

        int create=service.indexOf("@Override public void onCreate()");
        int stream=service.indexOf("private Notification streamNotification",create);
        String startup=service.substring(create,stream);
        int lifecycle=startup.indexOf("reconcileServiceLifecycle(\"state_restored\")");
        check(startup.indexOf("restoreState()")<lifecycle&&startup.indexOf("restoreBatchQueue()")<lifecycle&&startup.indexOf("restorePreparation()")<lifecycle&&startup.indexOf("restoreSourceTree()")<lifecycle,"startup computes lifecycle and persistence feedback only after every durable domain is restored");
        int promote=service.indexOf("private void promoteForeground"),reconcile=service.indexOf("private void reconcileServiceLifecycle",promote);
        String promotion=service.substring(promote,reconcile);
        check(promotion.contains("lastPublishedRestartWarning=getRestartStateWarning()")&&promotion.contains("body=(job==null?\"Panther is listening for BeanHouse TV\":status.message)+lastPublishedRestartWarning"),"first required post-restore foreground notification exposes and snapshots restart-state commit health");

        int notify=service.indexOf("private void notifyStatus(boolean durable)");
        int notifyEnd=service.indexOf("private synchronized boolean shouldAlertTerminal",notify);
        String live=service.substring(notify,notifyEnd);
        check(live.indexOf("persistStateAndBatch(durable)")<live.indexOf("publishStatusFeedback()"),"live notification derives warning after the attempted persistence transition");
        check(live.contains("String warning=getRestartStateWarning()")&&live.contains("body=status.message+warning"),"active, paused, and terminal foreground notification bodies share durability truth");
        check(live.contains("shouldAlertTerminal(kind)"),"durability feedback preserves terminal alert de-duplication");
        int queue=service.indexOf("private void notifyQueueChanged()",notifyEnd),listener=service.indexOf("public void setListener",queue);
        String queueFeedback=service.substring(queue,listener);
        check(queueFeedback.contains("!getRestartStateWarning().equals(lastPublishedRestartWarning)")&&queueFeedback.contains("publishStatusFeedback()"),"queue-only commit failure or recovery republishes status without another persistence attempt");
        int cancel=service.indexOf("public void cancelCurrent()",listener),waiting=service.indexOf("private int waitingCount",cancel);
        check(service.substring(cancel,waiting).contains("persistBatchQueue(true);notifyQueueChanged()"),"explicit cancel publishes a later batch persistence failure after its terminal update");

        int status=activity.indexOf("@Override public void onStatus");
        int announce=activity.indexOf("private void announceStatus",status);
        String statusUi=activity.substring(status,announce);
        check(statusUi.contains("String persistenceWarning=service.getRestartStateWarning()"),"visible and screen-reader status use the same service-authoritative warning");
        check(statusUi.contains("message.setText(current.message+persistenceWarning)")&&statusUi.contains(")+persistenceWarning;progress.setContentDescription(spoken)"),"warning reaches both rendered and spoken transfer feedback");
        check(activity.contains("boolean persistenceHealthy=service==null||service.isQueuePersistenceHealthy()"),"queue summary retains its dedicated persistence-health explanation");
        check(service.contains("transferStatePersistenceHealthy=committed")&&service.contains("batchStatePersistenceHealthy=committed")&&service.contains("preparationPersistenceHealthy=editor.commit()"),"warning inputs remain driven by checked durable commits");

        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");
        System.out.println("Cycle5Loop3DiscrepancySourceTest passed: "+assertions+" assertions");
    }
}
