package com.beanhouse.sender;

public final class SourceRoutePolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        String lan="10"+"."+"0"+"."+"0"+"."+"166";
        String lanFallback="192"+"."+"168"+"."+"1"+"."+"20";
        String overlay="100"+"."+"70"+"."+"0"+"."+"98";
        check(SourceRoutePolicy.select(lan,overlay).equals(lan),"the signaling socket route wins over a VPN default route");
        check(SourceRoutePolicy.reason(lan,lanFallback).equals("signal_socket"),"the selected reason is observable");
        check(SourceRoutePolicy.select("",lanFallback).equals(lanFallback),"validated LAN fallback remains available before signaling opens");
        check(SourceRoutePolicy.select(overlay,lanFallback).equals(lanFallback),"an overlay signaling route cannot displace the reachable LAN route");
        check(SourceRoutePolicy.reason("",lanFallback).equals("local_lan_fallback"),"LAN fallback reason is observable");
        check(SourceRoutePolicy.select("127.0.0.1","169.254.1.2").equals(""),"loopback and link-local candidates fail closed");
        check(SourceRoutePolicy.routeClass(lan).equals("private_lan"),"RFC1918 is classified without logging an address");
        check(SourceRoutePolicy.routeClass(overlay).equals("carrier_grade_nat"),"overlay/CGNAT space is distinguishable in telemetry");
        check(SourceRoutePolicy.routeClass("bad").equals("unavailable"),"invalid addresses remain unavailable");
        check(SourceRoutePolicy.select(overlay,"").equals(""),"an overlay-only route fails closed because the TV cannot be assumed to share it");
        System.out.println("SourceRoutePolicyTest passed: "+assertions+" assertions");
    }
}
