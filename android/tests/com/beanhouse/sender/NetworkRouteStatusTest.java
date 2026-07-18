package com.beanhouse.sender;

public final class NetworkRouteStatusTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check(NetworkRouteStatus.describe(false,"WIFI",false,"198.51.100.8").equals("Route unavailable • no active network"),"disconnected route hides stale address");
        check(NetworkRouteStatus.describe(true,"WIFI",false,"198.51.100.8").equals("Wi-Fi • unmetered • 198.51.100.8"),"wifi route");
        check(NetworkRouteStatus.describe(true,"MOBILE",true,"").equals("Cellular • metered • no IPv4 serving address"),"metered cellular route without a serving address is explicit");
        check(NetworkRouteStatus.describe(true,"ETHERNET",false,"192.0.2.2").startsWith("Ethernet • unmetered"),"ethernet route");
        check(NetworkRouteStatus.describe(true,null,true,null).equals("Network • metered • no IPv4 serving address"),"unknown route has safe fallback");
        System.out.println("NetworkRouteStatusTest passed: "+assertions+" assertions");
    }
}
