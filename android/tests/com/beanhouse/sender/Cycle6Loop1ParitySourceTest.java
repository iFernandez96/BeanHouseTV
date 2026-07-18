package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle6Loop1ParitySourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    private static String read(String root,String relative)throws Exception{return new String(Files.readAllBytes(Paths.get(root,relative)),StandardCharsets.UTF_8);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=read(args[0],"src/com/beanhouse/sender/TransferService.java"),activity=read(args[0],"src/com/beanhouse/sender/MainActivity.java")+read(args[0],"src/com/beanhouse/sender/CastSection.java")+read(args[0],"src/com/beanhouse/sender/SettingsSection.java"),logs=read(args[0],"src/com/beanhouse/sender/LogStore.java"),pause=read(args[0],"src/com/beanhouse/sender/TransferPausePolicy.java"),notification=read(args[0],"src/com/beanhouse/sender/NotificationStatePolicy.java");

        check(service.contains("sourceIdentityPersistenceHealthy=true"),"source identity has explicit persistence-health state");
        int identity=service.indexOf("public synchronized String getSourceId()");
        int identityEnd=service.indexOf("public boolean isSourceIdentityPersistenceHealthy",identity);
        String identityBody=service.substring(identity,identityEnd);
        check(identity>0,"source identity creation and retry are serialized");
        check(identityBody.contains("if(InstallIdentity.isValid(sourceId))")&&identityBody.contains("if(!sourceIdentityPersistenceHealthy&&preferences!=null)"),"cached session identity retries an earlier failed durable save");
        check(identityBody.contains("preferences.edit().putString(\"source_id\",sourceId).commit()"),"identity recovery uses a checked synchronous commit");
        check(identityBody.contains("source_id_save_recovered"),"successful retry is observable in diagnostics");
        check(identityBody.contains("if(InstallIdentity.isValid(current))")&&identityBody.contains("sourceIdentityPersistenceHealthy=true"),"valid restored identity is authoritative and healthy");
        check(identityBody.contains("sourceIdentityPersistenceHealthy=preferences.edit().putString(\"source_id\",created).commit()"),"new identity durability is captured from the actual commit result");
        check(identityBody.contains("source_id_save_failed")&&identityBody.contains("identity is session-only until storage recovers"),"initial persistence failure is explicit rather than silently claiming stability");
        check(identityBody.contains("source_id_created")&&identityBody.contains("durable=\"+sourceIdentityPersistenceHealthy"),"identity creation records whether the advertised identity survived restart");
        check(service.contains("public boolean isSourceIdentityPersistenceHealthy(){return sourceIdentityPersistenceHealthy;}"),"identity health is available to presentation and diagnostics");

        int warning=service.indexOf("public String getRestartStateWarning()");
        int warningEnd=service.indexOf("private List<BatchInput> uniqueBatchInputs",warning);
        check(service.substring(warning,warningEnd).contains("if(!sourceIdentityPersistenceHealthy)warning+=\" • Phone identity restart state could not be saved\""),"shared UI and notification feedback includes identity restart risk");
        int queue=service.indexOf("private void notifyQueueChanged()"),listener=service.indexOf("public void setListener",queue);
        check(service.substring(queue,listener).contains("publishRestartWarningIfChanged()")&&service.substring(queue,listener).contains("if(!serviceDestroyed&&!getRestartStateWarning().equals(lastPublishedRestartWarning))"),"identity failure and recovery republish status only when current warning truth changes");

        int advertise=service.indexOf("private void advertiseSource()"),ack=service.indexOf("private void acknowledgeTerminal",advertise);
        String advertisement=service.substring(advertise,ack);
        check(advertisement.indexOf("String identity=getSourceId()")<advertisement.indexOf("source.put(\"id\",identity)"),"advertisement uses the exact checked identity result");
        check(advertisement.contains("publishRestartWarningIfChanged()"),"identity save failure or recovery immediately reaches primary feedback");
        check(advertisement.contains("if(!sourceIdentityPersistenceHealthy)sourceStatus+=\" • phone identity is session-only until restart state can be saved\""),"advertised source status does not claim a failed identity is durable");
        check(activity.contains("String persistenceWarning=service.getRestartStateWarning()"),"visible and accessibility status inherit identity persistence truth");
        check(service.contains("final int generation=++signalGeneration")&&service.contains("signalListener(generation)"),"identity changes preserve latest signaling-client generation fencing");

        check(logs.contains("private static volatile boolean deviceIdPersistenceHealthy=true"),"diagnostic device identity tracks durable health independently from its session value");
        check(logs.contains("deviceIdPersistenceHealthy=preferences.edit().putString(\"device_id\",deviceId).commit()")&&logs.contains("device_id_persistence_failed"),"diagnostic identity creation checks and records a failed durable save");
        int retry=logs.indexOf("private static boolean retryDeviceIdPersistence()");
        int flush=logs.indexOf("private static void flushOnce",retry);
        String retryBody=logs.substring(retry,flush);
        check(retryBody.contains("synchronized(LOCK)")&&retryBody.contains("if(!preferences.edit().putString(\"device_id\",deviceId).commit())return false")&&retryBody.contains("deviceIdPersistenceHealthy=true"),"diagnostic identity retry serializes a checked commit before declaring recovery");
        check(logs.contains("if(retryDeviceIdPersistence())health(\"device_id_persistence_recovered\"")&&logs.contains("public static void requestFlush"),"normal diagnostic flush opportunities retry and report identity recovery");
        check(logs.contains("private static void health")&&logs.contains("emit(item,false)"),"identity persistence health events remain nonrecursive and are not re-enqueued for upload");
        check(pause.contains("enum ResumeBlocker")&&pause.contains("if(prepared)return ResumeBlocker.NONE")&&pause.contains("if(!routeReady)return ResumeBlocker.ROUTE_UNAVAILABLE")&&pause.contains("if(!httpHealthy)return ResumeBlocker.HTTP_UNHEALTHY"),"resume policy distinguishes prepared delivery from original delivery data-path readiness");
        check(service.contains("public boolean canResumeCurrent(){return resumeBlocker()==TransferPausePolicy.ResumeBlocker.NONE;}")&&service.contains("if(current==null||blocker!=TransferPausePolicy.ResumeBlocker.NONE)"),"service command execution rejects resume whenever authoritative readiness is blocked");
        check(service.contains("primaryAction(true,paused,canPauseCurrent(),canResumeCurrent())")&&notification.contains("if(paused)return canResume?PrimaryAction.RESUME:PrimaryAction.NONE"),"notification action is driven by the same authoritative resume decision");
        check(activity.contains("pausedNow?service.canResumeCurrent():service.canPauseCurrent()")&&activity.contains("service.getResumeUnavailableReason()"),"activity disables futile resume and exposes an actionable reason");
        check(service.contains("delivery_resume_blocked")&&service.contains("\"reason=\"+blocker.name().toLowerCase(Locale.US)"),"blocked resume attempts remain diagnosable without changing paused state");
        int health=service.indexOf("private void publishHttpHealth(");
        int healthEnd=service.indexOf("private void serveTracked",health);
        check(health>0&&healthEnd>health&&service.substring(health,healthEnd).contains("if(active)publishStatusFeedback()"),"listener health transitions republish active notifications so resume actions cannot remain stale");
        check(!service.contains("192.0.2.68")&&!service.contains("192.0.2.166")&&!service.contains("Runtime.getRuntime().exec(\"adb"),"prohibited device and stale LAN paths remain absent");

        System.out.println("Cycle6Loop1ParitySourceTest passed: "+assertions+" assertions");
    }
}
