package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class Cycle3Loop2RobustnessSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);

        check(activity.contains("new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<Runnable>(1),new ThreadPoolExecutor.DiscardOldestPolicy())"),"selected metadata uses one worker and one replaceable queued task");
        check(activity.contains("private volatile TransferService.Job metadataJob")&&activity.contains("metadataExecutor.shutdownNow()"),"selection generation is cross-thread visible and activity teardown stops queued work");
        check(activity.contains("if(activityDestroyed||metadataJob!=selected)return")&&activity.contains("metadataExecutor.execute"),"stale queued metadata work exits before provider inspection");
        check(activity.contains("getScaledFrameAtTime")&&activity.contains("boundedDimensions(parsePositive(width),parsePositive(height),960,540)"),"selected artwork requests a bounded decode when the platform supports it");
        check(activity.contains("boundedDimensions(frame.getWidth(),frame.getHeight(),960,540)"),"fallback artwork is bounded in both dimensions");
        check(activity.contains("metadata_frame_memory_failed")&&activity.contains("metadata_frame_scale_failed")&&activity.contains("continuing without artwork"),"decode and scaling OOM degrade honestly instead of escaping the worker");
        check(activity.contains("service.getStatus()!=current")&&activity.contains("stale_status_ignored"),"superseded immutable status callbacks cannot overwrite newer UI feedback");
        check(service.contains("transferPersistenceLock")&&service.contains("batchPersistenceLock"),"transfer and queue persistence have distinct serialization boundaries");
        check(service.contains("synchronized(batchPersistenceLock){persistBatchQueueLocked(durable);}")&&service.contains("synchronized(transferPersistenceLock){persistStateLocked(durable);}"),"state capture and write occur behind their persistence locks");
        check(service.contains("synchronized(transferPersistenceLock){clearTransferPreferencesLocked(durable);}"),"transfer clear cannot race a stale state writer");
        int removeStart=service.indexOf("public boolean removeQueueItem");
        int removeLockEnd=service.indexOf("if(removed==null)return false",removeStart);
        int removePersist=service.indexOf("persistBatchQueue(true)",removeStart);
        check(removeStart>=0&&removeLockEnd>removeStart&&removePersist>removeLockEnd,"waiting-item removal releases queueLock before serialized persistence");
        int matched=service.indexOf("matchedTransfer=true;");
        int fenced=service.indexOf("synchronized(serveLock){activeJobSockets.add(socket);}",matched);
        int headers=service.indexOf("writeTransferHeaders(out,partial",matched);
        check(matched>=0&&fenced>matched&&headers>fenced,"matched transfer socket is fenced before any 200/206 headers");
        check(service.contains("activeJobSockets.remove(socket);sourceRequestSockets.remove(socket);acceptedSockets.remove(socket)"),"every request exit removes early socket tracking");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address remains absent");
        System.out.println("Cycle3Loop2RobustnessSourceTest passed: "+assertions+" assertions");
    }
}
