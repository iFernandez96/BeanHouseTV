package com.beanhouse.sender;

import java.nio.charset.Charset;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class ServiceStartupSourceTest {
    private static int assertions;
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String service=read(args[0]+"/src/com/beanhouse/sender/TransferService.java"),activity=read(args[0]+"/src/com/beanhouse/sender/MainActivity.java")+read(args[0]+"/src/com/beanhouse/sender/CastSection.java");
        int create=service.indexOf("@Override public void onCreate()"),createEnd=service.indexOf("private void createChannel()",create),restore=service.indexOf("restoreState()",create),sourceRestore=service.indexOf("restoreSourceTree()",create),reconcile=service.indexOf("reconcileServiceLifecycle(\"state_restored\")",create),network=service.indexOf("registerNetworkObserver()",create);
        check(create>=0&&createEnd>create,"service onCreate exists");
        check(restore>create&&sourceRestore>restore,"transfer and source state restore first");
        check(reconcile>sourceRestore,"lifecycle decision follows full state restoration");
        check(network>reconcile,"network startup follows lifecycle decision");
        check(service.substring(create,createEnd).indexOf("startForeground(")<0,"onCreate has no unconditional foreground promotion");
        check(service.contains("ServiceStartupPolicy.evaluate(status.active,preparing,paused"),"runtime state feeds the pure policy");
        check(service.contains("stopForeground(false)"),"idle transition demotes foreground");
        check(service.contains("stopSelf(latestStartId)"),"idle transition stops started lifetime with its own start id");
        check(service.contains("START_STICKY:START_NOT_STICKY"),"restart mode is policy driven");
        check(service.contains("onUnbind(Intent intent)"),"last client unbind reconciles lifecycle");
        check(service.contains("reconcileServiceLifecycle(\"source_changed\")"),"shared-library changes reconcile lifecycle");
        int activityCreate=activity.indexOf("@Override public void onCreate"),activityResume=activity.indexOf("@Override protected void onResume",activityCreate),startCall=activity.indexOf("startService(serviceIntent)",activityResume);
        check(activityResume>activityCreate,"activity onResume exists");
        check(startCall>activityResume,"visible activity starts the bound service");
        check(!activity.contains("startForegroundService"),"activity no longer requests unconditional foreground startup");
        check(activity.contains("catch(Throwable error)"),"startup rejection is caught");
        System.out.println("ServiceStartupSourceTest passed: "+assertions+" assertions");
    }
    private static String read(String path)throws Exception{return new String(Files.readAllBytes(Paths.get(path)),Charset.forName("UTF-8"));}
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
}
