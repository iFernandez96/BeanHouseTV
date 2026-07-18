package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle5Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static int count(String text,String value){int result=0,at=0;while((at=text.indexOf(value,at))>=0){result++;at+=value.length();}return result;}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=new String(Files.readAllBytes(Paths.get(args[0],"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String signalClient=new String(Files.readAllBytes(Paths.get(args[0],"src/com/beanhouse/sender/SignalClient.java")),StandardCharsets.UTF_8);
        // RFC6455 transport lives in the extracted WebSocketConnection base; SignalClient is its sender-handshake subclass.
        String transport=new String(Files.readAllBytes(Paths.get(args[0],"src/com/beanhouse/sender/WebSocketConnection.java")),StandardCharsets.UTF_8);

        int create=service.indexOf("@Override public void onCreate()");
        int stream=service.indexOf("private Notification streamNotification",create);
        String startup=service.substring(create,stream);
        int lifecycle=startup.indexOf("reconcileServiceLifecycle(\"state_restored\")");
        check(startup.indexOf("restoreState()")<lifecycle,"recovery state is loaded before the restored lifecycle is chosen");
        check(startup.indexOf("restoreBatchQueue()")<lifecycle,"durable stage and pause state are loaded before restored lifecycle classification");
        check(startup.indexOf("restoreSourceTree()")<lifecycle,"shared-library state is loaded before restored lifecycle classification");
        int promote=service.indexOf("private void promoteForeground");
        int reconcileService=service.indexOf("private void reconcileServiceLifecycle",promote);
        String promotion=service.substring(promote,reconcileService);
        check(promotion.contains("NotificationStatePolicy.classify(status.active,paused,currentStage)"),"restored foreground notification uses the same state classifier as live updates");
        check(promotion.contains("String title=statusNotificationTitle(kind)"),"restored foreground notification uses the shared phase-aware title policy");

        int title=service.indexOf("private String statusNotificationTitle");
        int workers=service.indexOf("private static ThreadPoolExecutor createHttpWorkers",title);
        String titlePolicy=service.substring(title,workers);
        check(titlePolicy.contains("NotificationStatePolicy.terminal(kind)||kind==NotificationStatePolicy.Kind.PAUSED"),"terminal and paused restored states keep their distinct title");
        check(titlePolicy.contains("NotificationStatePolicy.terminalTitle(kind,job==null?null:job.name)"),"restored terminal title names the affected film");
        int notify=service.indexOf("private void notifyStatus(boolean durable)");
        int next=service.indexOf("private void notifyQueueChanged",notify);
        check(service.substring(notify,next).contains("String title=statusNotificationTitle(kind)"),"live publication and process restoration share one notification-title path");

        check(service.contains("private final Runnable resumePreparationTask=new Runnable(){public void run(){if(!serviceDestroyed)resumePreparation();}}"),"delayed preparation restoration is a named destroyed-service-fenced task");
        check(startup.contains("handler.postDelayed(resumePreparationTask,1200)"),"startup schedules only the removable preparation restoration task");
        check(!startup.contains("postDelayed(new Runnable(){public void run(){resumePreparation();}"),"startup has no anonymous preparation restoration callback that can outlive teardown");
        int resume=service.indexOf("private void resumePreparation()");
        int run=service.indexOf("private void runPreparation",resume);
        String resumeBody=service.substring(resume,run);
        check(resumeBody.indexOf("if(serviceDestroyed)return")<resumeBody.indexOf("++preparationGeneration"),"destroyed service rejects restoration before generation, locks, persistence, or worker startup");
        int destroy=service.indexOf("@Override public void onDestroy()");
        String teardown=service.substring(destroy);
        check(teardown.contains("handler.removeCallbacks(resumePreparationTask)"),"service teardown removes delayed preparation restoration");
        check(teardown.indexOf("serviceDestroyed=true")<teardown.indexOf("handler.removeCallbacks(resumePreparationTask)")&&teardown.contains("preparationGeneration++;disconnectPreparationRequests(\"service_shutdown\");releasePreparationLocks()"),"teardown fences both queued and already-running preparation work before releasing locks");

        int signalListener=service.indexOf("private SignalClient.Listener signalListener"),restartSignal=service.indexOf("private void restartSignalClient",signalListener);
        String signalBoundary=service.substring(signalListener,restartSignal);
        check(signalBoundary.contains("handler.post(new Runnable()")&&signalBoundary.contains("TransferService.this.onOpen()")&&signalBoundary.contains("TransferService.this.onMessage(message)")&&signalBoundary.contains("TransferService.this.onClosed()"),"signaling callbacks are serialized onto the service main handler before state mutation");
        check(count(signalBoundary,"if(isCurrentSignalGeneration(generation))")==3,"every signaling callback is rejected unless its client generation is still authoritative");
        int restartSignalEnd=service.indexOf("public synchronized String getSourceId",restartSignal);
        String restartSignalBody=service.substring(restartSignal,restartSignalEnd);
        check(restartSignalBody.contains("if(serviceDestroyed)return")&&restartSignalBody.indexOf("final int generation=++signalGeneration")<restartSignalBody.indexOf("old.stop()"),"endpoint replacement invalidates the old signaling generation before stopping it");
        check(restartSignalBody.contains("new SignalClient(dialOrder,8787,signalListener(generation))"),"new signaling client callbacks carry their exact service generation");
        check(teardown.indexOf("serviceDestroyed=true")<teardown.indexOf("signalGeneration++")&&teardown.indexOf("signalGeneration++")<teardown.indexOf("currentSignal.stop()")&&teardown.contains("signal=null"),"teardown invalidates callbacks and detaches the signaling client before stopping it");
        check(transport.contains("if(!running){try{created.close();}")&&transport.contains("Signaling client stopped during WebSocket upgrade"),"a client stopped during connection setup cannot publish a late open event");
        check(transport.contains("private void deliverMessage(int opcode,byte[] payload){if(!running||!connected)return"),"a stopped or disconnected signaling client cannot deliver an already-read message");

        int autoStart=service.indexOf("private void maybeAutoStartCurrent");
        int autoStartEnd=service.indexOf("private void sendOffer",autoStart);
        String autoStartBody=service.substring(autoStart,autoStartEnd);
        check(autoStartBody.startsWith("private void maybeAutoStartCurrent(){if(serviceDestroyed)return"),"batch auto-start rejects scheduling after service teardown");
        check(autoStartBody.contains("public void run(){if(serviceDestroyed||current!=job"),"an auto-start already queued before teardown cannot begin delivery afterward");
        check(teardown.indexOf("serviceDestroyed=true")<teardown.indexOf("batchAutoStart=false"),"teardown disables automatic batch continuation before background resources are released");

        int refresh=service.indexOf("private void refreshSourceNotification");
        int persistPreparation=service.indexOf("private void persistPreparation",refresh);
        check(service.substring(refresh,persistPreparation).contains("if(serviceDestroyed||status.active"),"late source health cannot republish a foreground notification after teardown");
        int open=service.indexOf("@Override public void onOpen()"),message=service.indexOf("@Override public void onMessage",open),advertise=service.indexOf("private void advertiseSource",message),closed=service.indexOf("@Override public void onClosed",advertise);
        check(service.substring(open,message).contains("if(serviceDestroyed)return"),"late signaling open callback is inert after teardown");
        check(service.substring(message,advertise).contains("if(serviceDestroyed)return"),"late signaling message callback cannot mutate stopped service state");
        check(service.substring(advertise,closed).contains("if(serviceDestroyed||signal==null)return"),"queued source advertisement is inert after teardown");
        int listen=service.indexOf("private void listen()",closed),publish=service.indexOf("private void publishHttpHealth",listen),serve=service.indexOf("private void serveTracked",publish);
        check(service.substring(closed,listen).contains("if(serviceDestroyed)return")&&service.substring(publish,serve).contains("if(serviceDestroyed)return;advertiseSource()"),"late signaling close and listener-health publication cannot notify UI or restart work after teardown");

        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");
        System.out.println("Cycle5Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
