package com.beanhouse.sender;

/** Host tests for {@link ServerDiscoveryPolicy} — the #24 auto-discovery adoption rules. */
public final class ServerDiscoveryPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        check("_beanhouse._tcp.".equals(ServerDiscoveryPolicy.SERVICE_TYPE),"NsdManager service type matches the contract");
        check(ServerDiscoveryPolicy.EXPECTED_PORT==8787,"signaling port matches the transport");

        // Adoption requires health confirmation + expected port + plausible host.
        check(ServerDiscoveryPolicy.adoptable("192.0.2.179",8787,true),"confirmed host on 8787 adopts");
        check(!ServerDiscoveryPolicy.adoptable("192.0.2.179",8787,false),"unconfirmed host never adopts");
        check(!ServerDiscoveryPolicy.adoptable("192.0.2.179",9000,true),"wrong port never adopts");
        check(!ServerDiscoveryPolicy.adoptable("evil host/../",8787,true),"implausible host never adopts");
        check(!ServerDiscoveryPolicy.adoptable(null,8787,true),"null host never adopts");

        check(ServerDiscoveryPolicy.plausibleHost("kali-server.local"),"hostname with dots and dashes is plausible");
        check(!ServerDiscoveryPolicy.plausibleHost("host with space"),"spaces rejected");
        check(!ServerDiscoveryPolicy.plausibleHost(""),"empty rejected");

        // Merge: discovered first, dedup, configured order preserved.
        String[] merged=ServerDiscoveryPolicy.mergedHosts("192.0.2.200",new String[]{"192.0.2.179","198.51.100.22"});
        check(merged.length==3&&"192.0.2.200".equals(merged[0])&&"192.0.2.179".equals(merged[1]),"discovered dials first");
        String[] dedup=ServerDiscoveryPolicy.mergedHosts("192.0.2.179",new String[]{"192.0.2.179","198.51.100.22"});
        check(dedup.length==2&&"192.0.2.179".equals(dedup[0]),"duplicate discovered host dedups");
        check(ServerDiscoveryPolicy.mergedHosts(null,new String[]{"a1"}).length==1,"null discovered keeps configured");

        check(ServerDiscoveryPolicy.changesOrder("192.0.2.200",new String[]{"192.0.2.179"}),"new first host changes order");
        check(!ServerDiscoveryPolicy.changesOrder("192.0.2.179",new String[]{"192.0.2.179","x"}),"same first host changes nothing");
        check(ServerDiscoveryPolicy.changesOrder("192.0.2.179",new String[0]),"empty list always changes");

        System.out.println("ServerDiscoveryPolicyTest passed: "+assertions+" assertions");
    }
}
