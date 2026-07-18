package com.beanhouse.sender;

public final class TransferPreflightGate {
    public enum Result {ACCEPTED,REJECTED,LATE_ACCEPTED,LATE_REJECTED,STALE}
    public enum Timeout {LEGACY_FALLBACK,REQUIRED_TIMEOUT,STALE}
    private String transferId="";private int generation;private boolean awaiting,legacyFallback,rejected;
    public synchronized void begin(String id,int value){transferId=id==null?"":id;generation=value;awaiting=true;legacyFallback=false;rejected=false;}
    public synchronized Result resolve(String id,boolean accepted){if(!transferId.equals(id))return Result.STALE;if(awaiting){awaiting=false;rejected=!accepted;return accepted?Result.ACCEPTED:Result.REJECTED;}if(legacyFallback){legacyFallback=false;rejected=!accepted;return accepted?Result.LATE_ACCEPTED:Result.LATE_REJECTED;}return Result.STALE;}
    public synchronized Timeout timeout(String id,int value,boolean allowLegacyFallback){if(!awaiting||generation!=value||!transferId.equals(id))return Timeout.STALE;awaiting=false;legacyFallback=allowLegacyFallback;return allowLegacyFallback?Timeout.LEGACY_FALLBACK:Timeout.REQUIRED_TIMEOUT;}
    public synchronized boolean timeout(String id,int value){return timeout(id,value,true)==Timeout.LEGACY_FALLBACK;}
    public synchronized boolean claimOffer(String id){if(rejected||!transferId.equals(id))return false;awaiting=false;legacyFallback=false;transferId="";return true;}
    public synchronized boolean isAwaiting(){return awaiting;}
    public synchronized void cancel(){awaiting=false;legacyFallback=false;rejected=false;transferId="";}
}
