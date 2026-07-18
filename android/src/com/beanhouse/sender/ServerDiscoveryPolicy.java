package com.beanhouse.sender;

/**
 * Pure decisions for phone-side server auto-discovery (cycle 7 #24). The server advertises
 * {@code _beanhouse._tcp} over mDNS (contract: docs/cycle7-fable-hardening/IMPL-sender-features.md);
 * the phone discovers it via NsdManager, confirms with a token-gated {@code GET /api/health}, and
 * only then trusts the host — a resolved-but-unconfirmed address is never adopted. The discovered
 * host is cached and dialled FIRST, ahead of the configured list, killing the stale-host bug
 * class. No android.* — host-tested.
 */
final class ServerDiscoveryPolicy {
    /** NsdManager service-type string (trailing dot per the platform's convention). */
    static final String SERVICE_TYPE="_beanhouse._tcp.";
    /** The signaling port the transport dials; a differently-bound server is logged, not adopted. */
    static final int EXPECTED_PORT=8787;
    /** How long one foreground discovery window runs before it stops (bounded battery cost). */
    static final long DISCOVERY_WINDOW_MS=25000;

    private ServerDiscoveryPolicy(){}

    /** Adopt only a health-confirmed host on the expected port with a plausible address. */
    static boolean adoptable(String host,int port,boolean healthConfirmed){
        return healthConfirmed&&port==EXPECTED_PORT&&plausibleHost(host);
    }

    /** A dotted IPv4 or hostname without spaces/slashes — defensive before it rides into a URL. */
    static boolean plausibleHost(String host){
        if(host==null||host.length()==0||host.length()>253)return false;
        for(int i=0;i<host.length();i++){
            char c=host.charAt(i);
            boolean ok=(c>='0'&&c<='9')||(c>='a'&&c<='z')||(c>='A'&&c<='Z')||c=='.'||c=='-';
            if(!ok)return false;
        }
        return true;
    }

    /** True when adopting this host would actually change the dialling order. */
    static boolean changesOrder(String discovered,String[] currentHosts){
        return currentHosts==null||currentHosts.length==0||!discovered.equals(currentHosts[0]);
    }

    /** The dial list: discovered host first, then the configured hosts minus duplicates. */
    static String[] mergedHosts(String discovered,String[] configured){
        if(discovered==null||!plausibleHost(discovered))return configured==null?new String[0]:configured;
        java.util.ArrayList<String> merged=new java.util.ArrayList<String>();
        merged.add(discovered);
        if(configured!=null)for(String host:configured)if(!merged.contains(host))merged.add(host);
        return merged.toArray(new String[merged.size()]);
    }
}
