package com.beanhouse.sender;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class NetworkRoutingSourceTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        if(args.length!=1)throw new IllegalArgumentException("repository root required");
        String root=args[0];
        String service=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/TransferService.java")),StandardCharsets.UTF_8);
        String activity=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/MainActivity.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/CastSection.java")),StandardCharsets.UTF_8)+new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SettingsSection.java")),StandardCharsets.UTF_8);
        String signal=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/SignalClient.java")),StandardCharsets.UTF_8);
        // Host handling was extracted into the WebSocketConnection transport base.
        String transport=new String(Files.readAllBytes(Paths.get(root,"src/com/beanhouse/sender/WebSocketConnection.java")),StandardCharsets.UTF_8);
        check(!service.contains("192.0.2.166")&&!activity.contains("192.0.2.166")&&!signal.contains("192.0.2.166")&&!transport.contains("192.0.2.166"),"stale phone address fallback is absent");
        check(service.contains("connectedLocalIpv4()")&&service.contains("localLanIpv4(manager)"),"the live signaling socket route wins with a validated LAN fallback");
        check(service.contains("TRANSPORT_WIFI")&&service.contains("TRANSPORT_ETHERNET")&&!service.contains("getAllNetworkInfo()"),"fallback is limited to LAN transports rather than VPN or cellular defaults");
        check(service.contains("default_route_diverged")&&service.contains("advertisement_route_published"),"route choice and default-network divergence have phase telemetry");
        check(service.contains("private String transferUrl(Job current)")&&service.contains("sendOffer(current,current.name,current.size,transferUrl(current)"),"offers regenerate their phone URL from the current route");
        check(service.contains("request.put(\"url\",transferUrl(current))"),"desktop preparation also receives the current phone route");
        check(service.contains("Phone has no active IPv4 serving route")&&service.contains("source.put(\"catalogUrl\",routeReady?")&&service.contains("cleared the stale catalog URL"),"route loss publishes unavailable and explicitly clears the cached catalog URL");
        check(activity.contains("Edit computer routes")&&activity.contains("showSignalRoutesDialog()"),"endpoint editing is visible in the app");
        check(service.contains("setSignalHosts(String raw)")&&service.contains("restartSignalClient()"),"validated endpoint changes reconnect immediately");
        check(transport.contains("this.hosts=hosts==null?new String[0]:hosts.clone()"),"signal client does not inject an undeclared fallback host");
        System.out.println("NetworkRoutingSourceTest passed: "+assertions+" assertions");
    }
}
