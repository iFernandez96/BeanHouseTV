package com.beanhouse.sender;

/** Pure retry gate for the diagnostics uploader. Prevents coalesced flush requests from bypassing backoff. */
final class DiagnosticFlushPolicy {
    static final long BASE_RETRY_MS=30_000L;
    static final long MAX_RETRY_MS=10*60_000L;
    private DiagnosticFlushPolicy(){}

    static long retryDelayMs(int consecutiveFailures){
        int shifts=Math.max(0,Math.min(5,consecutiveFailures-1));
        return Math.min(MAX_RETRY_MS,BASE_RETRY_MS<<shifts);
    }

    static long retryAt(long now,int consecutiveFailures){return now+retryDelayMs(consecutiveFailures);}
    static boolean canAttempt(long now,long retryAt){return retryAt<=0||now>=retryAt;}
    static boolean shouldCoalesce(boolean pending,long now,long retryAt){return pending&&canAttempt(now,retryAt);}
}
