package com.beanhouse.sender;

public final class TvRefreshPolicyTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        long now=1_000_000;

        // Never scan when unreachable or when BeanHouse itself is foreground (nothing to detect).
        check(!TvRefreshPolicy.shouldScanCatalog(0,false,false,0,now),"unreachable never scans");
        check(!TvRefreshPolicy.shouldScanCatalog(0,true,true,0,now),"beanVisible never scans");

        // Cadence: only every Nth poll scans (index 0,3,6...).
        check(TvRefreshPolicy.shouldScanCatalog(0,true,false,0,now),"poll 0 scans");
        check(!TvRefreshPolicy.shouldScanCatalog(1,true,false,0,now),"poll 1 skips");
        check(!TvRefreshPolicy.shouldScanCatalog(2,true,false,0,now),"poll 2 skips");
        check(TvRefreshPolicy.shouldScanCatalog(TvRefreshPolicy.SCAN_EVERY_N_POLLS,true,false,0,now),"poll N scans");

        // Pointer-quiet gate: a recent pointer gesture suppresses the scan even on a scan-cadence poll.
        long recentPointer=now-(TvRefreshPolicy.POINTER_QUIET_MS/2);
        check(!TvRefreshPolicy.shouldScanCatalog(0,true,false,recentPointer,now),"recent pointer suppresses scan");
        long oldPointer=now-(TvRefreshPolicy.POINTER_QUIET_MS+1);
        check(TvRefreshPolicy.shouldScanCatalog(0,true,false,oldPointer,now),"old pointer no longer suppresses");
        check(TvRefreshPolicy.shouldScanCatalog(0,true,false,0,now),"no pointer history scans");

        // Scan-abort on connect failure.
        check(TvRefreshPolicy.abortScanOnConnectFailure(true),"connect failure aborts the scan");
        check(!TvRefreshPolicy.abortScanOnConnectFailure(false),"a 404 does not abort the scan");

        System.out.println("TvRefreshPolicyTest passed: "+assertions+" assertions");
    }
}
