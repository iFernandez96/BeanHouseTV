package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class NotificationControlsSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String policy=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/NotificationStatePolicy.java")),StandardCharsets.UTF_8);
        String manifest=new String(Files.readAllBytes(Paths.get(root,"AndroidManifest.xml")),StandardCharsets.UTF_8);
        check(service.contains("ACTION_PAUSE")&&service.contains("ACTION_RESUME")&&service.contains("ACTION_CANCEL"),"all notification control actions are declared");
        check(service.contains("PrimaryAction.PAUSE")&&service.contains("\"Pause delivery\""),"pause action follows policy");
        check(service.contains("PrimaryAction.RESUME")&&service.contains("\"Resume delivery\""),"resume action follows policy");
        check(service.contains("\"Cancel delivery\"")&&service.contains("cancelCurrent()"),"cancel remains available and routed");
        check(service.contains("else if(ACTION_PAUSE.equals(action))")&&service.contains("else if(ACTION_RESUME.equals(action))"),"service command handler routes pause and resume");
        check(service.contains("NotificationStatePolicy.terminal(kind)")&&service.contains("terminalTitle")&&policy.contains("Kind.COMPLETE||kind==Kind.CANCELED||kind==Kind.FAILURE"),"completion, cancellation, and failure notifications are distinct");
        check(service.contains("Notification.CATEGORY_ERROR")&&service.contains("Notification.CATEGORY_STATUS"),"terminal categories differ");
        check(manifest.contains("android.permission.ACCESS_NETWORK_STATE"),"route inspection permission is declared");
        check(service.contains("getActiveNetworkInfo()")&&service.contains("isActiveNetworkMetered()")&&service.contains("getNetworkRouteStatus()"),"service exposes current route and metering");
        check(activity.contains("Network route •")&&activity.contains("service.getNetworkRouteStatus()"),"UI exposes the route label");
        check(service.contains("Network route • "+"\"+route"),"expanded notification exposes the route label");
        check(!service.contains("192.0.2.68")&&!activity.contains("192.0.2.68"),"off-limits TV address is absent from production sources");
        System.out.println("NotificationControlsSourceTest passed: "+assertions+" assertions");
    }
}
